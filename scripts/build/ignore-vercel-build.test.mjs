import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, matchesGlob } from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import config from '../../vercel.json' with { type: 'json' };

test('automatic www deployments require main or a dedicated preview branch', () => {
  const deploy = (name) => {
    const rules = Object.entries(config.git.deploymentEnabled).filter(([pattern]) =>
      matchesGlob(name, pattern)
    );
    return !rules.length || rules.some(([, enabled]) => enabled);
  };
  for (const branch of ['main', 'preview/tabs', 'preview/issue/42']) assert(deploy(branch), branch);
  for (const branch of ['topic', 'perf/www-preview-delivery', 'fix/components/tabs', 'preview-fix'])
    assert(!deploy(branch), branch);
});

test('build on unknown history, site changes, or a rename out of the build graph', (t) => {
  const cwd = mkdtempSync(join(tmpdir(), 'proto-ui-vercel-'));
  t.after(() => rmSync(cwd, { recursive: true, force: true }));
  const git = (...args) => execFileSync('git', args, { cwd, encoding: 'utf8' }).trim();
  const commit = (file) => {
    mkdirSync(dirname(join(cwd, file)), { recursive: true });
    writeFileSync(join(cwd, file), file);
    git('add', '--all');
    git(
      '-c',
      'user.name=Fixture',
      '-c',
      'user.email=fixture@example.invalid',
      'commit',
      '--no-gpg-sign',
      '-qm',
      'fixture'
    );
    return git('rev-parse', 'HEAD');
  };
  const [node, script] = config.ignoreCommand.split(' ');
  assert.equal(node, 'node');
  const ignored = (previous) => {
    const run = spawnSync(
      process.execPath,
      [fileURLToPath(new URL('../../' + script, import.meta.url))],
      {
        cwd,
        env: { ...process.env, VERCEL_GIT_PREVIOUS_SHA: previous },
        encoding: 'utf8',
      }
    );
    assert.equal(run.stderr, '');
    assert([0, 1].includes(run.status));
    return run.status === 0;
  };
  git('init', '-q');
  const base = commit('apps/www/src/site.ts');
  assert(!ignored(''));
  assert(!ignored('HEAD^'));
  assert(!ignored('f'.repeat(40)));
  for (const file of [
    '.github/workflows/ci.yml',
    'internal/records/log.md',
    'packages/compiler/test/a.mjs',
    'packages/modules/focus/test/a.test.ts',
    'spec/contracts/a.yaml',
  ]) {
    commit(file);
    assert(ignored(base), file);
  }
  for (const file of [
    'apps/www/src/button.mdx',
    'packages/compiler/src/producer.ts',
    'packages/prototypes/base/src/button.ts',
    'scripts/docs/public-doc-policy.mjs',
    'scripts/build/ignore-vercel-build.mjs',
    'pnpm-lock.yaml',
    'vercel.json',
    'new-input',
  ]) {
    const prior = git('rev-parse', 'HEAD');
    commit(file);
    assert(!ignored(prior), file);
  }
  commit('README.md');
  assert(!ignored(base), 'a docs-only follow-up must not hide a pending site change');
  const prior = git('rev-parse', 'HEAD');
  git('mv', 'apps/www/src/site.ts', 'internal/records/site.ts');
  commit('spec/tests/test.yaml');
  assert(!ignored(prior));
});
