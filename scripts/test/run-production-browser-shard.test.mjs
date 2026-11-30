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
const ids = [1, 2, 3, 4, 5, 6];

test('the scheduled matrix runs the complete inventory exactly once', () => {
  assert.match(workflow, /shard: \[1, 2, 3, 4, 5, 6\]/);
  assert.match(workflow, /--shard \$\{\{ matrix\.shard \}\}\/6/);
  const actual = ids.flatMap((id) => selectProductionBrowserShard(id, ids.length));
  assert.deepEqual(actual.sort(), PRODUCTION_BROWSER_SUITES.filter((file) => file !== search).sort());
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
