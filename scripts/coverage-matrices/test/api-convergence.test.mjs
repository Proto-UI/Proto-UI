import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import {
  assertShardContent,
  classifyEntry,
  classifyTarget,
  resolutionCategory,
} from '../api-convergence.mjs';

const root = fileURLToPath(new URL('../../../', import.meta.url));
const baselinePath = path.join(root, 'scripts/coverage-matrices/api-convergence-baseline.json');
const baseline = JSON.parse(fs.readFileSync(baselinePath, 'utf8'));
assert.ok(fs.statSync(baselinePath).size <= 200 * 1024);
const readShard = (shard) =>
  JSON.parse(fs.readFileSync(path.join(root, 'scripts/coverage-matrices', shard.path), 'utf8'))
    .rows;
const receipt = (state) =>
  state === 'compiled'
    ? { productionStatus: 'produced', validationError: null, emittedBytes: 10 }
    : { productionStatus: 'unavailable', validationError: null, emittedBytes: 0 };

test('target and entry classification preserve the compiled / partial / blocked contract', () => {
  assert.equal(classifyTarget(receipt('compiled')), 'compiled');
  assert.equal(classifyTarget(receipt('blocked')), 'blocked');
  assert.equal(
    classifyTarget({
      productionStatus: 'produced',
      validationError: { code: 'host-name' },
      emittedBytes: 0,
    }),
    'blocked'
  );
  assert.equal(
    classifyTarget({ productionStatus: 'produced', validationError: null, emittedBytes: 0 }),
    'blocked'
  );
  assert.equal(classifyEntry([receipt('compiled'), receipt('compiled')]), 'compiled');
  assert.equal(classifyEntry([receipt('compiled'), receipt('blocked')]), 'partial');
  assert.equal(classifyEntry([receipt('blocked'), receipt('blocked')]), 'blocked');
});

test('resolution categories cover core, hooks, modules and prototypes without false unresolved', () => {
  assert.equal(resolutionCategory(null), 'unresolved');
  assert.equal(
    resolutionCategory(path.join(root, 'packages/compiler/prelude/authoring.d.ts')),
    'authoring-dts'
  );
  for (const file of [
    'packages/core/src/index.ts',
    'packages/hooks/src/index.ts',
    'packages/modules/base/src/index.ts',
    'packages/prototypes/base/src/index.ts',
  ]) {
    assert.equal(resolutionCategory(path.join(root, file)), 'core-src', file);
  }
  for (const file of [
    'packages/core/dist/index.js',
    'packages/hooks/dist/index.js',
    'packages/modules/base/dist/index.js',
    'packages/prototypes/base/dist/index.js',
  ]) {
    assert.equal(resolutionCategory(path.join(root, file)), 'core-dist', file);
  }
  assert.equal(resolutionCategory(path.join(root, 'packages/runtime/src/index.ts')), 'unresolved');
});

test('D1 and D2 retain the registered three-column denominators', () => {
  assert.equal(baseline.d1.denominator, 1033);
  assert.equal(baseline.d1.files.length, 1033);
  assert.equal(new Set(baseline.d1.files).size, 1033);
  assert.ok(
    baseline.d1.files.every(
      (file) => file.startsWith('packages/prototypes/') && file.endsWith('.proto.ts')
    )
  );
  assert.deepEqual(
    { nonLucide: baseline.d2.nonLucide, lucide: baseline.d2.lucide, total: baseline.d2.total },
    { nonLucide: 1382, lucide: 1696, total: 3078 }
  );
  assert.equal(baseline.d2.nonLucide + baseline.d2.lucide, baseline.d2.total);
  for (const group of ['nonLucide', 'lucide']) {
    const rows = baseline.shards.d2[group].flatMap(readShard);
    assert.equal(rows.length, baseline.d2[group]);
    assert.equal(new Set(rows.map((row) => `${row.family}\0${row.exportName}`)).size, rows.length);
    assert.ok(rows.every((row) => row.group === group && row.prototypeName && row.exportName));
  }
});

test('resolution census is deterministic, complete, governed and bounded per shard', () => {
  assert.equal(baseline.census.deterministic, true);
  assert.equal(baseline.census.unresolved, 0);
  assert.match(baseline.census.inputs.lockfileSha256, /^[a-f0-9]{64}$/);
  assert.match(baseline.census.inputs.tsconfigSha256, /^[a-f0-9]{64}$/);
  assert.equal(baseline.census.families.length, 6);
  for (const family of baseline.census.families) {
    assert.equal(family.categories.unresolved, 0);
    assert.equal(
      Object.values(family.categories).reduce((sum, count) => sum + count, 0),
      family.resolutionCount
    );
    const rows = baseline.shards.resolutions[family.family].flatMap(readShard);
    assert.equal(rows.length, family.resolutionCount);
    assert.ok(
      rows.every((row) => ['authoring-dts', 'core-src', 'core-dist'].includes(row.category))
    );
  }
  const allShards = [
    ...baseline.shards.d2.nonLucide,
    ...baseline.shards.d2.lucide,
    ...Object.values(baseline.shards.resolutions).flat(),
    baseline.shards.diagnostics,
    baseline.shards.samples,
  ];
  const referenced = new Set(allShards.map((shard) => path.basename(shard.path)));
  assert.deepEqual(
    fs.readdirSync(path.join(root, 'scripts/coverage-matrices/api-convergence-baseline')).sort(),
    [...referenced].sort()
  );
  for (const shard of allShards) {
    assert.ok(shard.bytes <= 200 * 1024, shard.path);
    assert.equal(
      fs.statSync(path.join(root, 'scripts/coverage-matrices', shard.path)).size,
      shard.bytes
    );
  }
});

test('fixed sample contract includes the 0.4 positive and every official family within 30s', () => {
  assert.equal(baseline.d4.limitMs, 30_000);
  assert.ok(baseline.d4.wallClockMs <= baseline.d4.limitMs);
  assert.equal(baseline.d4.scope, 'sample');
  assert.deepEqual(baseline.sampleContract.families, [
    'base',
    'shadcn',
    'brutalist',
    'duostrap',
    'liquid-glass',
    'lucide',
  ]);
  assert.equal(baseline.sampleContract.entries.length, 8);
  assert.equal(new Set(baseline.sampleContract.entries.map((entry) => entry.id)).size, 8);
  assert.ok(
    baseline.sampleContract.entries.every((entry) => fs.existsSync(path.join(root, entry.file)))
  );
  assert.equal(
    baseline.sampleContract.entries.filter((entry) => entry.family === 'lucide').length,
    2
  );
  const samples = readShard(baseline.shards.samples);
  assert.equal(samples[0].id, 'fixture-badge');
  assert.equal(samples[0].state, 'compiled');
  for (const family of baseline.sampleContract.families)
    assert.ok(
      samples.some((sample) => sample.family === family),
      family
    );
  for (const sample of samples) {
    assert.equal(sample.targets.length, 6);
    assert.ok(['compiled', 'partial', 'blocked'].includes(sample.state));
    for (const target of sample.targets) {
      assert.ok(['compiled', 'blocked'].includes(target.state));
      assert.ok(target.diagnosticCount >= target.diagnostics.length);
    }
  }
  for (const group of ['nonLucide', 'lucide', 'total'])
    assert.equal(
      baseline.d4.entries[group],
      group === 'total' ? samples.length : samples.filter((sample) => sample.group === group).length
    );
  for (const states of Object.values(baseline.d4.states))
    assert.equal(states.nonLucide + states.lucide, states.total);
});

test('D3 is an observed diagnostic checklist rather than a percentage', () => {
  assert.equal(baseline.d3.denominator, null);
  const diagnostics = readShard(baseline.shards.diagnostics);
  assert.equal(diagnostics.length, baseline.d3.codes);
  assert.ok(diagnostics.length > 0);
  assert.equal(new Set(diagnostics.map((row) => row.code)).size, diagnostics.length);
  assert.ok(diagnostics.every((row) => row.category && row.ruleId && row.count > 0));
});

test('shard check rejects same-length D2/D3/D4 mutations and reports the field', () => {
  for (const [shard, key] of [
    [baseline.shards.d2.nonLucide[0], 'prototypeName'],
    [baseline.shards.diagnostics, 'code'],
    [baseline.shards.samples, 'publicName'],
  ]) {
    const file = path.basename(shard.path);
    const text = fs.readFileSync(path.join(root, 'scripts/coverage-matrices', shard.path), 'utf8');
    const committed = JSON.parse(text);
    assert.doesNotThrow(() => assertShardContent(file, committed, JSON.stringify(committed)));
    const mutated = structuredClone(committed);
    const original = mutated.rows[0][key];
    mutated.rows[0][key] = `${original.slice(0, -1)}${original.endsWith('X') ? 'Y' : 'X'}`;
    assert.equal(mutated.rows[0][key].length, original.length);
    assert.throws(
      () => assertShardContent(file, committed, JSON.stringify(mutated)),
      (error) =>
        error.message.includes(`${file} differs at $.rows[0].${key}`) &&
        error.message.includes(`expected ${JSON.stringify(original)}`) &&
        error.message.includes(`got ${JSON.stringify(mutated.rows[0][key])}`)
    );
  }
});

test('S0a tooling stays outside compiler implementation and slim-budget directories', () => {
  for (const directory of ['src', 'support', 'prelude']) {
    assert.equal(
      fs.existsSync(path.join(root, 'packages/compiler', directory, 'api-convergence.mjs')),
      false
    );
  }
  assert.equal(
    fs.existsSync(path.join(root, 'packages/compiler/test/api-convergence.node-test.mjs')),
    false
  );
});
