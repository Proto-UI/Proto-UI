import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { createRequire } from 'node:module';
import path from 'node:path';
import test from 'node:test';
import {
  discoverFamilies,
  measureEntry,
  planEntries,
} from './benchmarks/official-library-inventory.mjs';

const root = path.resolve(import.meta.dirname, '../../..');
const require = createRequire(import.meta.url);

test('the public aliases select one source binding per object across disjoint shards', async () => {
  const inventory = discoverFamilies();
  const { families } = inventory;
  const plan = planEntries(families);
  assert.deepEqual(Object.fromEntries(families.map((f) => [f.family, f.prototypeCount])), {
    base: 274,
    brutalist: 277,
    duostrap: 274,
    'liquid-glass': 270,
    lucide: 1696,
    shadcn: 287,
  });
  const objects = new Map();
  for (const { family, entry, exportName, aliases, id } of plan.entries) {
    const value = require(path.resolve(root, entry))[exportName];
    assert.equal(typeof value.setup, 'function');
    if (!objects.has(family)) objects.set(family, new Set());
    const seen = objects.get(family);
    assert.ok(!seen.has(value), id);
    seen.add(value);
    for (const alias of aliases)
      assert.equal(require(path.resolve(root, alias.entry))[alias.exportName], value, id);
  }
  const toggle = require(path.resolve(root, 'packages/prototypes/brutalist/src/index.ts')).toggle;
  const matches = plan.entries.filter(
    (e) => e.family === 'brutalist' && require(path.resolve(root, e.entry))[e.exportName] === toggle
  );
  assert.equal(matches.length, 1);
  const [binding] = matches;
  assert.equal(binding.exportName, 'default');
  assert.equal(binding.subpath, './toggle');
  assert.ok(binding.aliases.some((e) => e.subpath === '.' && e.exportName === 'brutalistToggle'));
  const shards = Array.from({ length: 7 }, (_, i) =>
    planEntries(families, { shard: i + 1, shards: 7 })
  );
  for (const shard of shards) assert.equal(shard.inventorySha256, plan.inventorySha256);
  assert.deepEqual(
    shards.flatMap((s) => s.entries.map((e) => e.id)).sort(),
    plan.entries.map((e) => e.id)
  );
  for (const shard of [0, 1.5, 3])
    assert.throws(() => planEntries(families, { shard, shards: 2 }), RangeError);
  assert.throws(() => planEntries(families, { shards: plan.totalEntries + 1 }), RangeError);
  const icon = plan.entries.find((e) => e.family === 'lucide' && e.subpath === './icons/activity');
  assert.equal(icon.exportName, 'default');
  assert.ok(
    icon.aliases.some((e) => e.subpath === './all' && e.exportName === 'lucideActivityIcon')
  );
  await assert.rejects(
    measureEntry({ ...icon, entrySha256: '0'.repeat(64) }, inventory),
    /Source changed/
  );
  await assert.rejects(measureEntry(icon), /Source changed/);
  const helper = path.resolve(root, 'packages/prototypes/lucide/src/icon/fixed.ts');
  const older = new Map(inventory.sources);
  assert.ok(older.has(helper));
  older.set(helper, createHash('sha256').update('export const previous = true;').digest('hex'));
  await assert.rejects(
    measureEntry(icon, { families, sources: older }),
    /Source changed.*icon[/\\]fixed\.ts/
  );
  const { resultSha256, ...row } = await measureEntry(icon, inventory);
  assert.equal(resultSha256, createHash('sha256').update(JSON.stringify(row)).digest('hex'));
  assert.deepEqual(Object.keys(row.targets).sort(), [
    'gpui',
    'react',
    'vue2',
    'vue3',
    'web-components',
  ]);
  assert.deepEqual(Object.keys(row.experimentalTargets), ['flutter']);
  assert.ok(
    row.frontend.analysisComplete || row.frontend.diagnosticsByCategory['compiler-missing'] > 0
  );
  for (const outcome of Object.values({ ...row.targets, ...row.experimentalTargets })) {
    assert.equal(outcome.nativeBuildVerified, false);
    assert.equal(outcome.independentTraceVerified, false);
    if (row.producer.status !== 'produced') {
      assert.equal(outcome.reason, 'source-production-unavailable');
      assert.equal(outcome.sourceGenerated, false);
    }
  }
});
