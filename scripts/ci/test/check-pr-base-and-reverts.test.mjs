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

/** main grows after the branch point; the branch leaves the file untouched. */
function staleBaseFixture(t) {
  const r = repo(t);
  r.write('a.txt', 'base\n');
  r.write('b.txt', 'shared\n');
  const branchPoint = r.commit('base');
  // The PR branch changes only b.txt.
  r.git('checkout', '-q', '-b', 'feature');
  r.write('b.txt', 'feature\n');
  const head = r.commit('feature');
  // main changes a.txt and b.txt after the branch point.
  r.git('checkout', '-q', 'main');
  r.write('a.txt', 'main moved\n');
  r.write('b.txt', 'main moved too\n');
  const target = r.commit('main moves');
  return { ...r, branchPoint, head, target };
}

const run = (fixture, overrides = {}) =>
  evaluate({
    cwd: fixture.root,
    baseRef: 'main',
    headSha: fixture.head,
    targetRef: fixture.target,
    mainBranch: 'main',
    labels: [],
    ...overrides,
  });

test("a stale branch that leaves main's changed file alone is flagged", (t) => {
  const fixture = staleBaseFixture(t);
  const result = run(fixture);
  assert.equal(result.baseViolation, null);
  assert.deepEqual(result.revertedPaths, ['a.txt']);
});

test('a branch that edits the same file is not a revert', (t) => {
  const fixture = staleBaseFixture(t);
  // Rewrite history so the branch also touches a.txt, on top of its own change.
  fixture.git('checkout', '-q', 'feature');
  fixture.write('a.txt', 'feature thought\n');
  const head = fixture.commit('feature touches both');
  const result = run(fixture, { headSha: head });
  assert.deepEqual(result.revertedPaths, []);
});

test('a branch rebased onto main reports nothing', (t) => {
  const r = repo(t);
  r.write('a.txt', 'base\n');
  r.write('b.txt', 'shared\n');
  r.commit('base');
  r.git('checkout', '-q', '-b', 'feature');
  r.write('b.txt', 'feature\n');
  r.commit('feature');
  // main moves a file the branch never touches, then the branch rebases.
  r.git('checkout', '-q', 'main');
  r.write('a.txt', 'main moved\n');
  const target = r.commit('main moves');
  r.git('checkout', '-q', 'feature');
  r.git('rebase', '-q', target);
  const head = r.git('rev-parse', 'HEAD');
  const result = evaluate({
    cwd: r.root,
    baseRef: 'main',
    headSha: head,
    targetRef: target,
    mainBranch: 'main',
    labels: [],
  });
  assert.deepEqual(result.revertedPaths, []);
});

test('deleting a file main changed is a revert', (t) => {
  const fixture = staleBaseFixture(t);
  // The branch still carries the merge-base a.txt, then deletes it.
  fixture.git('checkout', '-q', 'feature');
  rmSync(join(fixture.root, 'a.txt'));
  const head = fixture.commit('feature deletes a.txt');
  const result = run(fixture, { headSha: head });
  assert.ok(result.revertedPaths.includes('a.txt'), JSON.stringify(result.revertedPaths));
});

test('restoring a file main deleted is a revert', (t) => {
  const r = repo(t);
  r.write('keep.txt', 'keep\n');
  r.write('gone.txt', 'original\n');
  r.commit('base');
  r.git('checkout', '-q', '-b', 'feature');
  r.write('keep.txt', 'feature\n');
  const head = r.commit('feature edits keep');
  r.git('checkout', '-q', 'main');
  rmSync(join(r.root, 'gone.txt'));
  const target = r.commit('main deletes gone.txt');
  const result = run({ ...r, head, target });
  assert.ok(result.revertedPaths.includes('gone.txt'), JSON.stringify(result.revertedPaths));
});

test('a non-main base is a violation even with the intended-revert label', (t) => {
  const fixture = staleBaseFixture(t);
  const result = run(fixture, { baseRef: 'stacked/other', labels: [INTENDED_REVERT_LABEL] });
  assert.equal(result.baseViolation?.kind, 'base-ref');
  // The label suppresses revert detection but never the base check.
  assert.deepEqual(result.revertedPaths, []);
  assert.equal(result.intended, true);
});

test('the intended-revert label suppresses revert detection on a main base', (t) => {
  const fixture = staleBaseFixture(t);
  const result = run(fixture, { labels: [INTENDED_REVERT_LABEL] });
  assert.deepEqual(result.revertedPaths, []);
  assert.equal(result.intended, true);
});

test('unrelated histories do not throw', (t) => {
  const r = repo(t);
  r.write('a.txt', 'a\n');
  r.commit('base');
  r.git('checkout', '-q', '--orphan', 'detached-history');
  r.write('z.txt', 'z\n');
  const head = r.commit('orphan');
  const result = evaluate({
    cwd: r.root,
    baseRef: 'main',
    headSha: head,
    targetRef: 'main',
    mainBranch: 'main',
    labels: [],
  });
  assert.deepEqual(result.revertedPaths, []);
});

test('both main and the PR deleting the same file is not a revert', (t) => {
  const r = repo(t);
  r.write('keep.txt', 'keep\n');
  r.write('gone.txt', 'original\n');
  r.commit('base');
  r.git('checkout', '-q', '-b', 'feature');
  rmSync(join(r.root, 'gone.txt'));
  const head = r.commit('feature deletes gone.txt');
  r.git('checkout', '-q', 'main');
  rmSync(join(r.root, 'gone.txt'));
  const target = r.commit('main deletes gone.txt');
  const result = run({ ...r, head, target });
  assert.deepEqual(result.revertedPaths, []);
});
