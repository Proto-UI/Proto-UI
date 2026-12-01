import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import YAML from 'yaml';
import { test } from 'node:test';
import { selectProductionBrowserShard } from './run-production-browser-shard.mjs';
import {
  LIQUID_ELEVATION_PRODUCTION_SUITE,
  PRODUCTION_BROWSER_OWNERS,
  PRODUCTION_BROWSER_SUITES,
} from './runtime-test-plan.mjs';

const workflow = readFileSync(
  new URL('../../.github/workflows/ci-production-suites.yml', import.meta.url),
  'utf8'
);
const representative =
  'apps/www/src/content/docs/zh-cn/finf-representative-features.browser.test.ts';
const hover = 'apps/www/src/content/docs/zh-cn/demo-liquid-glass-hover.browser.test.ts';
const ids = [1, 2, 3, 4, 5, 6];

test('the scheduled matrix and dedicated owners cover the complete inventory exactly once', () => {
  assert.match(workflow, /shard: \[1, 2, 3, 4, 5, 6\]/);
  assert.match(workflow, /--shard \$\{\{ matrix\.shard \}\}\/6/);
  const actual = ids.flatMap((id) => selectProductionBrowserShard(id, ids.length));
  const dedicated = PRODUCTION_BROWSER_SUITES.filter(
    (file) =>
      PRODUCTION_BROWSER_OWNERS[file] !== '.github/workflows/ci-production-suites.yml' ||
      file === LIQUID_ELEVATION_PRODUCTION_SUITE
  );
  assert.deepEqual([...actual, ...dedicated].sort(), [...PRODUCTION_BROWSER_SUITES].sort());
});

test('Representative Features and Liquid Hover own complete isolated jobs', () => {
  assert.deepEqual(selectProductionBrowserShard(5, 6), [representative]);
  assert.deepEqual(selectProductionBrowserShard(6, 6), [hover]);
  for (const id of ids.slice(0, 4)) {
    const original = selectProductionBrowserShard(id, 4);
    assert.deepEqual(
      selectProductionBrowserShard(id, 6),
      original.filter((file) => file !== representative && file !== hover)
    );
  }
  assert.deepEqual(selectProductionBrowserShard(5, 5), [representative]);
  assert.ok(selectProductionBrowserShard(2, 5).includes(hover));
  assert.ok(selectProductionBrowserShard(1, 1).includes(representative));
  assert.ok(selectProductionBrowserShard(1, 1).includes(hover));
});

test('invalid matrix indexes do not select a suite', () => {
  assert.throws(() => selectProductionBrowserShard(0, 6), /out of bounds/);
  assert.throws(() => selectProductionBrowserShard(7, 6), /out of bounds/);
});

test('Shadcn Card capture runs on its owner across the actual production matrix', () => {
  const job = YAML.parse(workflow).jobs['production-browser'];
  const shardIds = job.strategy.matrix.shard;
  const scope = job.steps.find((step) => step.id === 'shadcn-card');
  const total = String(scope.env.SHARD_TOTAL).replace(
    '${{ strategy.job-total }}',
    String(shardIds.length)
  );
  const root = mkdtempSync(join(tmpdir(), 'pui-card-shard-'));
  const suite = 'apps/www/src/content/docs/zh-cn/demo-shadcn-card.browser.test.ts';
  let owners = 0;
  try {
    for (const index of shardIds) {
      const dir = join(root, String(index));
      mkdirSync(dir);
      const envFile = join(dir, 'env');
      const outputFile = join(dir, 'output');
      writeFileSync(envFile, '');
      writeFileSync(outputFile, '');
      const result = spawnSync('bash', ['-euo', 'pipefail', '-c', scope.run], {
        cwd: fileURLToPath(new URL('../../', import.meta.url)),
        encoding: 'utf8',
        env: {
          ...process.env,
          RUNNER_TEMP: dir,
          GITHUB_ENV: envFile,
          GITHUB_OUTPUT: outputFile,
          SHARD_INDEX: String(index),
          SHARD_TOTAL: total,
        },
      });
      assert.equal(result.status, 0, `shard ${index}: ${result.stderr}`);
      const selected = selectProductionBrowserShard(index, shardIds.length).includes(suite);
      const output = readFileSync(outputFile, 'utf8');
      assert.equal(output, selected ? 'selected=true\n' : '');
      assert.equal(
        readFileSync(envFile, 'utf8'),
        selected ? `PUI_SHADCN_CARD_EVIDENCE_DIR=${join(dir, 'shadcn-card-evidence')}\n` : ''
      );
      owners += Number(selected);
    }
    assert.equal(owners, 1);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
