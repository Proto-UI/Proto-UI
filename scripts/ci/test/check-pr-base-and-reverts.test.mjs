// Fixtures build real repositories, so every assertion below runs against
// git's own object model rather than a mock of it.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';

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
