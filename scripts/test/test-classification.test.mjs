import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import {
  SIGNAL_FIXTURES,
  THREE_SIGNAL_SOURCE,
  BUSY_TEST_SOURCE,
} from './fixtures/test-classification-signals.mjs';
import {
  TEST_CATEGORIES,
  classifyTestFile,
  detectStrongDomains,
  evaluateTestClassification,
} from './test-classification.mjs';

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const cli = path.join(repoRoot, 'scripts/test/test-classification.mjs');

function withFixtureRoot(prefix, files, run) {
  const root = mkdtempSync(path.join(os.tmpdir(), prefix));
  try {
    for (const [repoPath, content] of Object.entries(files)) {
      const fullPath = path.join(root, repoPath);
      mkdirSync(path.dirname(fullPath), { recursive: true });
      writeFileSync(fullPath, content);
    }
    return run(root);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}

test('test classification exposes exactly the nine required categories', () => {
  assert.deepEqual(TEST_CATEGORIES, [
    'behavior',
    'contract',
    'integration',
    'browser',
    'consumer',
    'generated-output',
    'release',
    'static-analysis',
    'benchmark',
  ]);
});

test('classifyTestFile assigns one category per path and honors overrides', () => {
  assert.equal(classifyTestFile('packages/core/test/toggle-state.test.ts'), 'behavior');
  assert.equal(classifyTestFile('apps/www/test/button.browser.test.ts'), 'browser');
  assert.equal(classifyTestFile('scripts/benchmark/test/batch.test.mjs'), 'benchmark');
  assert.equal(classifyTestFile('scripts/release/test/asset.test.mjs'), 'release');
  assert.equal(
    classifyTestFile('packages/adapters/web-component/test/input.consumer.test.ts'),
    'consumer'
  );
  assert.equal(classifyTestFile('packages/runtime/test/mount.integration.test.ts'), 'integration');
  assert.equal(
    classifyTestFile('internal/contracts/types/panel.contract.v0.type-test.ts'),
    'contract'
  );
  assert.equal(
    classifyTestFile('packages/compiler/test/generated-verification.node-test.mjs'),
    'generated-output'
  );
  assert.equal(classifyTestFile('scripts/analysis/test/layers.test.mjs'), 'static-analysis');
  assert.equal(
    classifyTestFile('packages/core/test/toggle-state.test.ts', {
      'packages/core/test/toggle-state.test.ts': 'contract',
    }),
    'contract'
  );
  assert.equal(classifyTestFile('./packages/core/test/plain.node-test.mjs'), 'behavior');
});

test('detectStrongDomains reports each harness signal independently and together', () => {
  assert.deepEqual(detectStrongDomains(SIGNAL_FIXTURES.browser), ['browser']);
  assert.deepEqual(detectStrongDomains(SIGNAL_FIXTURES.benchmark), ['benchmark']);
  assert.deepEqual(detectStrongDomains(SIGNAL_FIXTURES.release), ['release']);
  assert.deepEqual(detectStrongDomains(SIGNAL_FIXTURES.consumer), ['consumer']);
  assert.deepEqual(detectStrongDomains(SIGNAL_FIXTURES['generated-output']), ['generated-output']);
  assert.deepEqual(detectStrongDomains(SIGNAL_FIXTURES['static-analysis']), ['static-analysis']);
  assert.deepEqual(detectStrongDomains(SIGNAL_FIXTURES.contract), ['contract']);
  assert.deepEqual(detectStrongDomains(THREE_SIGNAL_SOURCE), [
    'browser',
    'benchmark',
    'static-analysis',
  ]);
  assert.deepEqual(detectStrongDomains(BUSY_TEST_SOURCE), [
    'browser',
    'benchmark',
    'consumer',
    'static-analysis',
  ]);
});

test('evaluateTestClassification accepts a valid ledger and rejects ledger defects', () => {
  withFixtureRoot(
    'test-classification-ok-',
    {
      'scripts/test/new-name.test.mjs': 'test',
      'packages/core/test/keep.test.ts': 'test',
    },
    (root) => {
      const ledger = {
        schemaVersion: 1,
        overrides: {},
        migrations: [
          {
            from: 'scripts/test/old-name.test.mjs',
            to: 'scripts/test/new-name.test.mjs',
            category: 'behavior',
          },
        ],
        retained: [],
      };
      const report = evaluateTestClassification({ root, ledger });
      assert.deepEqual(report.violations, []);
      assert.equal(report.ok, true);
      assert.equal(report.tests.length, 2);
      assert.equal(report.counts.behavior, 2);
    }
  );

  withFixtureRoot(
    'test-classification-bad-',
    {
      'scripts/test/old-name.test.mjs': 'test',
      'scripts/test/renamed.test.mjs': 'test',
      'packages/core/test/keep.test.ts': 'test',
    },
    (root) => {
      const ledger = {
        schemaVersion: 1,
        overrides: { 'packages/core/test/missing.test.ts': 'contract' },
        migrations: [
          {
            from: 'scripts/test/old-name.test.mjs',
            to: 'scripts/test/renamed.test.mjs',
            category: 'static-analysis',
          },
          {
            from: 'scripts/test/old-name.test.mjs',
            to: 'scripts/test/renamed.test.mjs',
            category: 'behavior',
          },
          {
            from: 'scripts/test/old-name.test.mjs',
            to: 'scripts/test/wave2-next.test.mjs',
            category: 'behavior',
          },
        ],
        retained: [{ path: 'packages/core/test/keep.test.ts', reason: 'short' }],
      };
      const report = evaluateTestClassification({ root, ledger });
      assert.equal(report.ok, false);
      const codes = new Set(report.violations.map((violation) => violation.code));
      for (const code of [
        'override-unknown-test',
        'migration-source-present',
        'migration-target-missing',
        'migration-category-mismatch',
        'migration-duplicate-target',
        'migration-forbidden-name',
        'retained-reason-short',
        'retained-not-forbidden',
      ]) {
        assert.ok(codes.has(code), `expected violation ${code}`);
      }
    }
  );

  withFixtureRoot(
    'test-classification-domains-',
    {
      'packages/core/test/busy.test.ts': BUSY_TEST_SOURCE,
    },
    (root) => {
      const ledger = { schemaVersion: 1, overrides: {}, migrations: [], retained: [] };
      const report = evaluateTestClassification({ root, ledger });
      assert.equal(report.ok, false);
      assert.ok(
        report.violations.some(
          (violation) =>
            violation.code === 'multi-domain-test-split-required' &&
            violation.path === 'packages/core/test/busy.test.ts'
        )
      );
    }
  );
});

test('repository test classification ledger resolves every test into the nine categories', () => {
  const report = evaluateTestClassification({ root: repoRoot });
  assert.deepEqual(report.violations, []);
  assert.equal(report.ok, true);
  assert.ok(report.tests.length >= 2500);
  assert.ok(report.migrations > 0);
  for (const category of TEST_CATEGORIES) {
    assert.ok(report.counts[category] > 0, `category ${category} must have at least one test`);
  }
  const ledger = JSON.parse(
    readFileSync(path.join(repoRoot, 'scripts/test/test-classification.json'), 'utf8')
  );
  const retainedPaths = new Set(ledger.retained.map((entry) => entry.path));
  for (const publicContract of [
    'internal/contracts/types/as-hook.contract.v0.type-test.ts',
    'internal/contracts/types/dialog-as-hook.contract.v0.type-test.ts',
    'packages/compiler/test/adapter-as-hook-bridge.node-test.mjs',
    'packages/runtime/test/contract/as-hook.v0.contract.test.ts',
  ]) {
    assert.ok(
      retainedPaths.has(publicContract),
      `${publicContract} must be a retained public contract exception`
    );
  }
});

test('test classification CLI returns documented exit codes and JSON mapping', () => {
  withFixtureRoot(
    'test-classification-cli-',
    {
      'scripts/test/sample.test.mjs': 'test',
    },
    (root) => {
      writeFileSync(
        path.join(root, 'scripts/test/test-classification.json'),
        JSON.stringify({ schemaVersion: 1, overrides: {}, migrations: [], retained: [] })
      );
      const okRun = spawnSync(process.execPath, [cli, '--root', root, '--json'], {
        encoding: 'utf8',
      });
      assert.equal(okRun.status, 0);
      const parsed = JSON.parse(okRun.stdout);
      assert.equal(parsed.ok, true);
      assert.deepEqual(parsed.tests, [
        { path: 'scripts/test/sample.test.mjs', category: 'behavior', strongDomains: [] },
      ]);

      writeFileSync(path.join(root, 'scripts/test/sample.test.mjs'), BUSY_TEST_SOURCE);
      const badRun = spawnSync(process.execPath, [cli, '--root', root], { encoding: 'utf8' });
      assert.equal(badRun.status, 1);
      assert.match(badRun.stderr, /multi-domain-test-split-required/);
    }
  );

  const helpRun = spawnSync(process.execPath, [cli, '--help'], { encoding: 'utf8' });
  assert.equal(helpRun.status, 0);
  assert.match(helpRun.stdout, /^Usage:/);

  const usageRun = spawnSync(process.execPath, [cli, '--unknown-flag'], { encoding: 'utf8' });
  assert.equal(usageRun.status, 64);
  assert.match(usageRun.stderr, /unknown argument/);
});
