import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { selectProductionBrowserShard } from './run-production-browser-shard.mjs';
import { PRODUCTION_BROWSER_SUITES } from './runtime-test-plan.mjs';

const workflow = readFileSync(
  new URL('../../.github/workflows/ci-production-suites.yml', import.meta.url),
  'utf8'
);
const search = 'apps/www/src/content/docs/zh-cn/site-search-production.browser.test.ts';
const representative =
  'apps/www/src/content/docs/zh-cn/finf-representative-features.browser.test.ts';
const hover = 'apps/www/src/content/docs/zh-cn/demo-liquid-glass-hover.browser.test.ts';
const ids = [1, 2, 3, 4, 5];

test('the scheduled matrix runs the complete inventory exactly once', () => {
  assert.match(workflow, /shard: \[1, 2, 3, 4, 5\]/);
  assert.match(workflow, /--shard \$\{\{ matrix\.shard \}\}\/5/);
  const actual = ids.flatMap((id) => selectProductionBrowserShard(id, ids.length));
  assert.deepEqual(actual.sort(), PRODUCTION_BROWSER_SUITES.filter((file) => file !== search).sort());
});

test('only Representative Features is moved, preserving native Liquid Hover on shard 2', () => {
  assert.deepEqual(selectProductionBrowserShard(5, 5), [representative]);
  for (const id of ids.slice(0, 4)) {
    const original = selectProductionBrowserShard(id, 4);
    assert.deepEqual(
      selectProductionBrowserShard(id, 5),
      original.filter((file) => file !== representative)
    );
  }
  assert.ok(selectProductionBrowserShard(2, 5).includes(hover));
  assert.ok(selectProductionBrowserShard(1, 1).includes(representative));
});

test('invalid matrix indexes do not select a suite', () => {
  assert.throws(() => selectProductionBrowserShard(0, 5), /out of bounds/);
  assert.throws(() => selectProductionBrowserShard(6, 5), /out of bounds/);
});
