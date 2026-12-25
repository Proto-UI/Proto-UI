import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import YAML from 'yaml';
import { test } from 'node:test';
import { selectProductionBrowserShard } from './run-production-browser-shard.mjs';
import { PRODUCTION_BROWSER_OWNERS, PRODUCTION_BROWSER_SUITES } from './runtime-test-plan.mjs';

const workflow = readFileSync(
  new URL('../../.github/workflows/ci-production-suites.yml', import.meta.url),
  'utf8'
);
const ids = [1, 2, 3];

test('the scheduled matrix and dedicated owners cover the complete inventory exactly once', () => {
  assert.match(workflow, /shard: \[1, 2, 3\]/);
  assert.match(workflow, /--shard \$\{\{ matrix\.shard \}\}\/3/);
  const actual = ids.flatMap((id) => selectProductionBrowserShard(id, ids.length));
  const dedicated = PRODUCTION_BROWSER_SUITES.filter(
    (file) => PRODUCTION_BROWSER_OWNERS[file] !== '.github/workflows/ci-production-suites.yml'
  );
  assert.deepEqual([...actual, ...dedicated].sort(), [...PRODUCTION_BROWSER_SUITES].sort());
});

test('invalid matrix indexes do not select a suite', () => {
  assert.throws(() => selectProductionBrowserShard(0, 4), /out of bounds/);
  assert.throws(() => selectProductionBrowserShard(5, 4), /out of bounds/);
});
