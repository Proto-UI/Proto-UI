// Fixtures build real repositories, so every assertion below runs against
// git's own object model rather than a mock of it.
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

import { evaluate, INTENDED_REVERT_LABEL } from '../check-pr-base-and-reverts.mjs';

function repo(t) {
  const root = mkdtempSync(join(tmpdir(), 'pr-guard-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const git = (...args) => execFileSync('git', args, { cwd: root, encoding: 'utf8' }).trim();
  git('init', '-q', '-b', 'main');
  git('config', 'user.name', 'Guard Fixture');
  git('config', 'user.email', 'guard@example.invalid');
  git('config', 'commit.gpgsign', 'false');
  const commit = (message) => {
    git('add', '-A');
    git('commit', '-qm', message);
    return git('rev-parse', 'HEAD');
  };
  const write = (path, contents) => {
    mkdirSync(join(root, path, '..'), { recursive: true });
    writeFileSync(join(root, path), contents);
  };
  return { root, git, commit, write };
}

test('PR merge verification binds direct and stacked checkouts to the event and preserves revert checks', (t) => {
  const r = repo(t);
  r.write('shared', 'original');
  const root = r.commit('root');
  r.write('shared', 'updated');
  const base = r.commit('target');
  r.write('change', 'feature');
  const head = r.commit('child');
  r.write('shared', 'original');
  const revert = r.commit('restore old shared file');
  const merge = (first, second, result = second) =>
    r.git('commit-tree', `${result}^{tree}`, '-p', first, '-p', second, '-m', 'proposed merge');
  const guard = fileURLToPath(new URL('../check-pr-base-and-reverts.mjs', import.meta.url));
  const event = join(r.root, '.git', 'event.json');
  const output = join(r.root, '.git', 'output');
  function check(
    commit,
    { tip = head, stack, labels = [], sha = commit, target = { sha: base } } = {}
  ) {
    r.git('switch', '--detach', '-q', commit);
    writeFileSync(output, '');
    writeFileSync(
      event,
      JSON.stringify({ pull_request: { base: target, head: { sha: tip }, stack, labels } })
    );
    return spawnSync(process.execPath, [guard, '--verify-merge'], {
      cwd: r.root,
      env: {
        ...process.env,
        GITHUB_EVENT_PATH: event,
        GITHUB_SHA: sha,
        PR_GUARD_CWD: r.root,
        GITHUB_REPOSITORY: 'owner/project',
        GITHUB_OUTPUT: output,
      },
      encoding: 'utf8',
    });
  }
  const direct = merge(base, head);
  const parent = merge(root, base);
  const stacked = merge(parent, head);
  const stack = { base: { sha: root, ref: 'main' }, position: 2 };
  assert.equal(check(direct).status, 0);
  assert.equal(readFileSync(output, 'utf8'), `target_sha=${base}\n`);
  assert.equal(check(stacked, { stack }).status, 0);
  assert.equal(check(direct, { stack }).status, 0);
  const otherRoot = r.git('commit-tree', `${root}^{tree}`, '-m', 'unrelated history');
  const wrongRoot = { ...stack, base: { sha: otherRoot } };
  assert.equal(check(stacked, { stack: wrongRoot }).status, 2);
  const previous = r.git('commit-tree', `${root}^{tree}`, '-p', root, '-m', 'prior layer');
  const nested = merge(merge(merge(root, previous), base), head);
  assert.equal(check(nested, { stack: { ...stack, position: 3 } }).status, 0);
  assert.equal(check(nested, { stack }).status, 2);
  assert.equal(check(stacked).status, 2);
  assert.equal(check(stacked, { stack, sha: direct }).status, 2);
  assert.equal(check(stacked, { stack, tip: revert }).status, 2);
  assert.equal(check(merge(parent, head, base), { stack }).status, 2);
  assert.equal(check(merge(merge(root, base, head), head), { stack }).status, 2);
  const unrelated = merge(root, head, base);
  const labels = [{ name: INTENDED_REVERT_LABEL }];
  assert.equal(check(merge(unrelated, head), { stack, labels }).status, 2);
  const restored = merge(parent, revert);
  const flagged = check(restored, { stack, tip: revert });
  assert.equal(flagged.status, 1);
  assert.match(flagged.stderr, /shared.*restores the previous target version/);
  assert.equal(check(restored, { stack, tip: revert, labels }).status, 0);

  // The parent branch acquired an independent change after the child opened.
  r.git('switch', '--detach', '-q', base);
  r.write('extra', 'parent');
  const advanced = r.commit('advance target');
  const target = { sha: base, ref: 'feature/parent', repo: { full_name: 'owner/project' } };
  const branch = `refs/remotes/origin/${target.ref}`;
  const proposal = merge(root, advanced);
  const combine = (tip) =>
    r.git(
      'commit-tree',
      r.git('merge-tree', '--write-tree', proposal, tip),
      '-p',
      proposal,
      '-p',
      tip,
      '-m',
      'updated proposal'
    );
  const updated = combine(head);
  assert.equal(check(updated, { stack, target, labels }).status, 2);
  r.git('update-ref', branch, advanced);
  assert.equal(check(updated, { stack, target }).status, 0);
  assert.equal(readFileSync(output, 'utf8'), `target_sha=${advanced}\n`);
  assert.equal(check(updated, { stack, target: { ...target, sha: otherRoot } }).status, 2);
  assert.equal(
    check(updated, { stack, target: { ...target, repo: { full_name: 'other/project' } } }).status,
    2
  );
  assert.equal(check(combine(revert), { stack, target, tip: revert }).status, 1);
  assert.equal(readFileSync(output, 'utf8'), '');
  r.git('update-ref', branch, head);
  assert.equal(check(updated, { stack, target, labels }).status, 2);

  // The target moved while GitHub built the merge, and may have moved again since.
  const main = { ...target, ref: 'main' };
  const onAdvanced = (tip) =>
    r.git(
      'commit-tree',
      r.git('merge-tree', '--write-tree', advanced, tip),
      '-p',
      advanced,
      '-p',
      tip,
      '-m',
      'direct proposal'
    );
  const later = r.git('commit-tree', `${advanced}^{tree}`, '-p', advanced, '-m', 'later target');
  for (const fetched of [advanced, later]) {
    r.git('update-ref', 'refs/remotes/origin/main', fetched);
    assert.equal(check(onAdvanced(head), { target: main }).status, 0);
    assert.equal(readFileSync(output, 'utf8'), `target_sha=${advanced}\n`);
  }
  assert.equal(check(onAdvanced(revert), { target: main, tip: revert }).status, 1);
  assert.equal(check(onAdvanced(head), { target: { ...main, sha: later } }).status, 2);
  r.git('update-ref', 'refs/remotes/origin/main', base);
  assert.equal(check(onAdvanced(head), { target: main }).status, 2);
});

test('a child keeps independent parent changes and flags a restored target blob', (t) => {
  const r = repo(t);
  r.write('shared', 'first');
  r.commit('root');
  r.git('switch', '-qc', 'parent');
  r.write('shared', 'second');
  r.commit('parent version');
  r.git('switch', '-qc', 'child');
  r.write('child', 'feature');
  const head = r.commit('child');
  r.git('switch', '-q', 'parent');
  r.write('parent', 'independent');
  const targetRef = r.commit('parent advances');
  const check = (headSha, labels = []) => evaluate({ cwd: r.root, targetRef, headSha, labels });
  assert.deepEqual(check(head).revertedPaths, []);
  r.git('switch', '-q', 'child');
  r.write('shared', 'first');
  const revert = r.commit('restore previous version');
  assert.deepEqual(check(revert).revertedPaths, ['shared']);
  assert.deepEqual(check(revert, [INTENDED_REVERT_LABEL]).revertedPaths, []);
  r.git('switch', '-q', 'parent');
  r.write('shared', 'third');
  const conflicting = r.commit('parent conflict');
  assert.throws(() => evaluate({ cwd: r.root, targetRef: conflicting, headSha: revert }));
});

test('replay only the child after a squash, preserve other branches and reject a stale lease', (t) => {
  const r = repo(t);
  r.write('base', 'base');
  r.commit('base');
  r.git('switch', '-qc', 'parent');
  r.write('parent', 'p1');
  const parent = r.commit('parent');
  r.git('switch', '-qc', 'child');
  r.write('child', 'c1');
  const child = r.commit('child');
  r.git('branch', 'other-stack');
  r.git('switch', '-q', 'main');
  r.git('merge', '--squash', 'parent');
  r.write('parent', 'p2');
  const landed = r.commit('updated parent squash');
  r.git('switch', '--detach', '-q', child);
  const replay = new URL('../replay-stack-layer.sh', import.meta.url).pathname;
  execFileSync(replay, [parent, child, landed], { cwd: r.root });
  assert.equal(r.git('rev-list', '--count', `${landed}..HEAD`), '1');
  assert.equal(r.git('show', 'HEAD:parent'), 'p2');
  assert.equal(r.git('show', 'HEAD:child'), 'c1');
  assert.equal(r.git('rev-parse', 'other-stack'), child);
  const replacement = r.git('rev-parse', 'HEAD');
  r.git('switch', '-q', 'child');
  r.write('concurrent', 'work');
  const concurrent = r.commit('concurrent push');
  r.git('switch', '--detach', '-q', replacement);
  assert.throws(() =>
    r.git('push', `--force-with-lease=refs/heads/child:${child}`, '.', 'HEAD:refs/heads/child')
  );
  assert.equal(r.git('rev-parse', 'child'), concurrent);
});
