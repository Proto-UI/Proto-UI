import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import test from 'node:test';
import { initializeTagPromotion, runStoredTagPromotion } from '../stored-tag-promotion.mjs';

const entries = ['z', 'a'].map((name) => ({
  name, version: '1.1.0',
  integrity: 'sha512-' + createHash('sha512').update(name).digest('base64'),
}));
const release = { sourceSha: 'a'.repeat(40), version: '1.1.0', channel: 'latest', entries };

function fixture() {
  const records = new Map();
  const tags = new Map([['a', '1.0.0'], ['z', '1.0.0']]);
  const writes = [];
  const progress = [];
  const store = () => ({
    createPlan: async (key, record) => {
      if (records.has(key)) throw new Error('Plan already exists');
      records.set(key, JSON.stringify(record));
    },
    loadPlan: async (key) => records.has(key) ? JSON.parse(records.get(key)) : null,
    saveProgress: async (key, result) => { progress.push({ key, ...structuredClone(result) }); },
  });
  const registry = (deny) => ({
    readIntegrity: async (name) => entries.find((entry) => entry.name === name).integrity,
    readTag: async (name) => tags.get(name),
    setTag: async (name, version) => {
      assert.equal(records.size, 1);
      assert.equal(progress.at(-1).receipt.results.find((row) => row.name === name).state, 'attempted');
      if (name === deny) throw new Error('write denied');
      tags.set(name, version);
      writes.push(name);
    },
  });
  return { records, tags, writes, progress, store, registry };
}

test('retry stops before writes if a newer release moved a consumer tag', async () => {
  const f = fixture();
  await initializeTagPromotion(release, f.registry(), f.store());
  await assert.rejects(runStoredTagPromotion(release, f.registry('z'), f.store()), /incomplete/);
  assert.deepEqual(f.writes, ['a']);
  f.tags.set('z', '1.2.0');
  await assert.rejects(initializeTagPromotion(release, f.registry(), f.store()), /already exists/);
  await assert.rejects(runStoredTagPromotion(release, f.registry(), f.store()),
    (error) => /Tag drift on z: 1.2.0/.test(error.cause?.message));
  assert.deepEqual(f.writes, ['a']);
  assert.equal(f.tags.get('z'), '1.2.0');
  assert.equal(f.progress.at(-1).receipt.phase, 'incomplete');
});

test('lost original plan fails closed even if registry can be read', async () => {
  const f = fixture();
  await initializeTagPromotion(release, f.registry(), f.store());
  await assert.rejects(runStoredTagPromotion(release, f.registry('z'), f.store()), /incomplete/);
  f.records.clear();
  await assert.rejects(runStoredTagPromotion(release, f.registry(), f.store()), /Missing original tag plan/);
  assert.deepEqual(f.writes, ['a']);
});

test('changed source or BOM cannot substitute for stored plan; order is canonical', async () => {
  const f = fixture();
  await initializeTagPromotion(release, f.registry(), f.store());
  await assert.rejects(runStoredTagPromotion({ ...release, sourceSha: 'b'.repeat(40) },
    f.registry(), f.store()), /does not match release identity/);
  await assert.rejects(runStoredTagPromotion({ ...release, entries: entries.slice(1) },
    f.registry(), f.store()), /does not match release identity/);
  assert.deepEqual(f.writes, []);
  const receipt = await runStoredTagPromotion({ ...release, entries: [...entries].reverse() },
    f.registry(), f.store());
  assert.equal(receipt.phase, 'complete');
  assert.deepEqual(f.writes, ['a', 'z']);
});

test('another worker finishes without rewriting a completed tag', async () => {
  const f = fixture();
  await initializeTagPromotion(release, f.registry(), f.store());
  await assert.rejects(runStoredTagPromotion(release, f.registry('z'), f.store()), /incomplete/);
  const receipt = await runStoredTagPromotion(release, f.registry(), f.store());
  assert.equal(receipt.phase, 'complete');
  assert.deepEqual(f.writes, ['a', 'z']);
  assert.deepEqual(f.progress.at(-1).receipt, receipt);
});

test('wrong consumer channel stops both entry points before any registry or store access', async () => {
  const rcVersion = '1.1.0-rc.1';
  const rc = { ...release, version: rcVersion, entries: entries.map((row) => ({ ...row, version: rcVersion })) };
  const blocked = new Proxy({}, { get() { assert.fail('unexpected registry or store access'); } });
  for (const entryPoint of [initializeTagPromotion, runStoredTagPromotion]) {
    await assert.rejects(entryPoint(rc, blocked, blocked), /requires consumer channel next/);
    await assert.rejects(entryPoint({ ...release, channel: 'next' }, blocked, blocked), /requires consumer channel latest/);
  }
});

test('a prerelease can advance next without touching latest', async () => {
  const f = fixture();
  const version = '1.1.0-rc.1';
  const rc = { ...release, channel: 'next', version, entries: entries.map((row) => ({ ...row, version })) };
  const registry = f.registry();
  const scope = (call) => (name, ...args) => {
    assert.equal(args.at(-1), 'next');
    return call(name, ...args);
  };
  registry.readTag = scope(registry.readTag);
  registry.setTag = scope(registry.setTag);
  await initializeTagPromotion(rc, registry, f.store());
  assert.equal((await runStoredTagPromotion(rc, registry, f.store())).phase, 'complete');
  assert.deepEqual(f.writes, ['a', 'z']);
});
