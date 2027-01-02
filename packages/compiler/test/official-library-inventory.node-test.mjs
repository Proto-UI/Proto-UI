import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { createRequire } from 'node:module';
import path from 'node:path';
import test from 'node:test';
import { PROTO_TARGETS } from '../src/ir.ts';
import {
  discoverFamilies,
  measureEntry,
  measureEntries,
  planEntries,
  summarizeCoverage,
} from './benchmarks/official-library-inventory.mjs';

const root = path.resolve(import.meta.dirname, '../../..');
const require = createRequire(import.meta.url);

test('the public aliases select one source binding per object across disjoint shards', async () => {
  const inventory = discoverFamilies();
  const { families } = inventory;
  const plan = planEntries(families);
  assert.deepEqual(Object.fromEntries(families.map((f) => [f.family, f.prototypeCount])), {
    base: 276,
    brutalist: 278,
    duostrap: 274,
    'liquid-glass': 274,
    lucide: 1696,
    shadcn: 288,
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
  for (const [family, subpath, defaultExport] of [
    ['base', './select/content/proto', 'default'],
    ['brutalist', './select', 'selectContent'],
  ]) {
    const explicitSelect = plan.entries.filter(
      (e) =>
        e.family === family && e.subpath === subpath && e.exportName === 'webRetainedSelectContent'
    );
    assert.equal(explicitSelect.length, 1, family);
    const select = require(path.resolve(root, explicitSelect[0].entry));
    assert.notEqual(select.webRetainedSelectContent, select[defaultExport]);
    assert.equal(select.webRetainedSelectContent.name, `${family}-select-content-web-retained`);
    assert.equal(select[defaultExport].name, `${family}-select-content`);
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
  assert.deepEqual(Object.keys(row.targets), [...PROTO_TARGETS]);
  assert.ok(
    row.frontend.analysisComplete || row.frontend.diagnosticsByCategory['compiler-missing'] > 0
  );
  for (const outcome of Object.values(row.targets)) {
    assert.equal(outcome.nativeBuildVerified, false);
    assert.equal(outcome.independentTraceVerified, false);
    if (row.producer.status !== 'produced') {
      assert.equal(outcome.reason, 'source-production-unavailable');
      assert.equal(outcome.sourceGenerated, false);
    }
  }

  // Keep the selector order even when another entry separates two exports.
  const [first, second] = plan.entries.filter(
    (e) => e.family === 'base' && e.subpath === './accordion'
  );
  assert.equal(first.entry, second.entry);
  const missing = { ...first, exportName: 'missing', id: 'negative:missing' };
  const batch = await measureEntries([first, icon, missing, second], inventory);
  assert.deepEqual(batch, [
    await measureEntry(first, inventory),
    { resultSha256, ...row },
    await measureEntry(missing, inventory),
    await measureEntry(second, inventory),
  ]);
  assert.deepEqual(
    batch.map((v) => v.producer.status),
    ['produced', 'produced', 'unavailable', 'produced']
  );
  assert.equal(batch[0].closureDigest, batch[3].closureDigest);
  assert.notEqual(batch[0].targets.react.outputSha256, batch[3].targets.react.outputSha256);
  await assert.rejects(
    measureEntries([first, { ...second, entrySha256: icon.entrySha256 }], inventory),
    /Source changed/
  );

  // The styled packages keep their original group exports. Select their narrow
  // default bindings even when the group also imports a legacy root.
  const leaves = plan.entries.filter(({ subpath }) =>
    /^\.\/(tabs|checkbox-group)\/[^/]+\/proto$/.test(subpath)
  );
  for (const { family } of families.filter(({ family }) => family !== 'lucide')) {
    const parts = ['content', 'list', 'root', 'trigger'];
    if (family !== 'brutalist') parts.push('indicator');
    assert.deepEqual(
      leaves.filter((e) => e.family === family).map((e) => e.subpath),
      [
        './checkbox-group/all/proto',
        './checkbox-group/item/proto',
        ...(family === 'base' || family === 'shadcn' ? ['./checkbox-group/root/proto'] : []),
        ...parts.map((part) => `./tabs/${part}/proto`),
      ].sort(),
      family
    );
  }
  for (const leaf of await measureEntries(leaves, inventory)) {
    assert.equal(leaf.exportName, 'default', leaf.id);
    const group = leaf.subpath.split('/').slice(0, 2).join('/');
    assert.ok(
      leaf.aliases.some(({ subpath }) => subpath === group),
      leaf.id
    );
    assert.equal(leaf.producer.status, 'produced', leaf.id);
    for (const target of ['react', 'vue2', 'vue3', 'web-components'])
      assert.ok(leaf.targets[target].sourceGenerated, `${leaf.id} on ${target}`);
  }

  const glass = families.find((family) => family.family === 'liquid-glass');
  const entry = 'packages/prototypes/liquid-glass/src/button/button.proto.ts';
  const { targets } = await measureEntry(
    {
      family: glass.family,
      package: glass.package,
      sourceDigest: glass.sourceDigest,
      entry,
      entrySha256: inventory.sources.get(path.resolve(root, entry)),
      exportName: 'default',
      publicName: 'OfficialProbe',
    },
    inventory
  );
  assert.equal(targets.gpui.sourceGenerated, true);
  assert.equal(targets.gpui.nativeBuildVerified, false);
  assert.ok(
    targets.gpui.warnings.some(
      (w) =>
        w.category === 'host-limit' &&
        w.code === 'host-unexpressed' &&
        w.source.file.endsWith('held-button.ts') &&
        w.message.includes('grow')
    )
  );
  assert.deepEqual(targets.flutter.warnings, []);
});

test('partial measurements keep unrun pairs, blocked production and independent evidence separate', async () => {
  const inventory = discoverFamilies();
  const { entries, totalEntries } = planEntries(inventory.families);
  const toggle = entries.find((e) => e.family === 'base' && e.subpath === './toggle');
  const item = entries.find(
    (e) => e.family === 'base' && e.subpath === './checkbox-group/item/proto'
  );
  const missing = { ...item, exportName: 'missing', id: 'negative:missing' };
  const rows = await measureEntries([toggle, item, missing], inventory, { verifyWeb: true });
  const { totals, byTarget, byFamily } = summarizeCoverage(rows, inventory.families);
  assert.equal(totals.totalPairs, totalEntries * PROTO_TARGETS.length);
  assert.equal(totals.measuredPairs, rows.length * PROTO_TARGETS.length);
  assert.equal(totals.unmeasuredPairs, totals.totalPairs - totals.measuredPairs);
  assert.equal(totals.productionUnavailable, PROTO_TARGETS.length);
  assert.equal(
    Object.values(totals.sourceLegality).reduce((sum, n) => sum + n, 0),
    totals.measuredPairs
  );
  assert.equal(rows[1].sourceLegality, rows[2].sourceLegality);
  assert.equal(byFamily.base.measuredPairs, totals.measuredPairs);
  assert.equal(byFamily.lucide.unmeasuredPairs, byFamily.lucide.totalPairs);
  assert.equal(byTarget.gpui.targetRejections['host-lowering'], 1);
  assert.equal(byTarget.gpui.nativeBuildsVerified, 0);
  assert.equal(byTarget.flutter.independentTracesVerified, 0);
  assert.equal(byTarget.flutter.nativeBuildGaps['not-run'], byTarget.flutter.generated);
  for (const target of ['react', 'vue2', 'vue3', 'web-components']) {
    const outcome = rows[0].targets[target];
    assert.ok(outcome.nativeBuildVerified, `${target}: ${outcome.nativeBuildError}`);
    assert.ok(outcome.independentTraceVerified, `${target}: ${outcome.independentTraceError}`);
    assert.equal(byTarget[target].nativeBuildsVerified, 2);
    assert.equal(byTarget[target].independentTracesVerified, 1);
    assert.deepEqual(byTarget[target].independentTraceGaps, { 'no-scenario': 1, 'no-output': 1 });
  }
  assert.equal(totals.nativeBuildsVerified, 8);
  assert.equal(totals.independentTracesVerified, 4);
  for (const { resultSha256, ...row } of rows)
    assert.equal(resultSha256, createHash('sha256').update(JSON.stringify(row)).digest('hex'));
});

test('a broken Web module only blocks its own build and trace', async () => {
  const { verifyWebOutputs } = await import('./benchmarks/official-library-web.mjs');
  const rows = ['good', 'bad'].map((id) => ({
    id,
    targets: Object.fromEntries(
      PROTO_TARGETS.map((target) => [
        target,
        { sourceGenerated: target === 'react', nativeBuildVerified: false },
      ])
    ),
  }));
  await verifyWebOutputs(rows, [
    { react: 'export const answer: number = 42;' },
    { react: 'export const answer: number = "wrong";' },
  ]);
  const [good, bad] = rows.map((row) => row.targets.react);
  assert.equal(good.nativeBuildVerified, true);
  assert.equal(good.independentTraceReason, 'no-scenario');
  assert.equal(bad.nativeBuildVerified, false);
  assert.equal(bad.nativeBuildReason, 'build-failed');
  assert.match(bad.nativeBuildError, /not assignable/);
  assert.equal(bad.independentTraceReason, 'build-failed');
});
