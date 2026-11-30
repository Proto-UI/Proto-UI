import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import test from 'node:test';
import { prepareTagPromotion, promoteReleaseTags } from '../tag-promotion.mjs';

const digest = (value) => 'sha512-' + createHash('sha512').update(value).digest('base64');
const bom = ['@example/a', '@example/b'].map((name) => ({
  name, version: '1.1.0-rc.1', integrity: digest(name),
}));

function fixture() {
  const integrity = new Map(bom.map(({ name, integrity }) => [name, integrity]));
  const tags = new Map([['@example/a', '1.0.0'], ['@example/b', null]]);
  const writes = [];
  const receipts = [];
  const persist = async (receipt) => { receipts.push(receipt); };
  const registry = {
    readIntegrity: async (name, version) => version === bom[0].version ? integrity.get(name) : null,
    readTag: async (name, channel) => { assert.equal(channel, 'next'); return tags.get(name); },
    setTag: async (name, version, channel) => {
      assert.equal(channel, 'next');
      assert.equal(receipts.at(-1).results.find((row) => row.name === name).state, 'attempted');
      writes.push(name);
      tags.set(name, version);
    },
  };
  return { integrity, tags, writes, receipts, persist, registry };
}

test('no tag writes before the complete BOM exists with exact integrity', async () => {
  const f = fixture();
  f.integrity.delete('@example/b');
  await assert.rejects(prepareTagPromotion(bom, 'next', f.registry), /missing version/);
  f.integrity.set('@example/b', digest('wrong'));
  await assert.rejects(prepareTagPromotion(bom, 'next', f.registry), /integrity mismatch/);
  assert.deepEqual(f.writes, []);
  assert.deepEqual([...f.tags.values()], ['1.0.0', null]);
});

test('reject duplicate package entries, invalid SRI and non-consumer channels', async () => {
  const { registry } = fixture();
  await assert.rejects(prepareTagPromotion([bom[0], bom[0]], 'next', registry), /duplicate/);
  await assert.rejects(prepareTagPromotion([{ ...bom[0], integrity: 'sha512-no' }], 'next', registry), /Invalid/);
  await assert.rejects(prepareTagPromotion(bom, 'staging', registry), /channel/);
});

test('prewrite receipt, per-write receipts and full final snapshot', async () => {
  const f = fixture();
  const plan = await prepareTagPromotion(bom, 'next', f.registry);
  const receipt = await promoteReleaseTags(plan, f.registry, f.persist);
  assert.deepEqual(f.writes, ['@example/a', '@example/b']);
  assert.deepEqual(receipt.results.map(({ state }) => state), ['promoted', 'promoted']);
  assert.deepEqual(f.receipts.at(-1), receipt);
  assert.equal(receipt.phase, 'complete');
});

test('failed write after success: preserve snapshot and resume original plan', async () => {
  const f = fixture();
  const plan = await prepareTagPromotion(bom, 'next', f.registry);
  const fail = { ...f.registry, setTag: (...args) => {
    if (args[0] === '@example/b') throw new Error('denied');
    return f.registry.setTag(...args);
  } };
  await assert.rejects(promoteReleaseTags(plan, fail, f.persist), (error) => {
    assert.equal(error.receipt.phase, 'incomplete');
    assert.deepEqual(error.receipt.results.map(({ state }) => state), ['promoted', 'unconfirmed']);
    return true;
  });
  const receipt = await promoteReleaseTags(f.receipts.at(-1).plan, f.registry, f.persist);
  assert.deepEqual(f.writes, ['@example/a', '@example/b']);
  assert.equal(receipt.phase, 'complete');
});

test('reject a newer tag on any package before touching the channel', async () => {
  const f = fixture();
  const plan = await prepareTagPromotion(bom, 'next', f.registry);
  f.tags.set('@example/b', '2.0.0');
  await assert.rejects(promoteReleaseTags(plan, f.registry, f.persist),
    (error) => /Tag drift on @example\/b/.test(error.cause.message));
  assert.deepEqual(f.writes, []);
  assert.equal(f.tags.get('@example/b'), '2.0.0');
});

test('ambiguous timeout after a changed tag is not success; retry accepts same target', async () => {
  const f = fixture();
  const plan = await prepareTagPromotion(bom, 'next', f.registry);
  const ambiguous = { ...f.registry, async setTag(...args) {
    await f.registry.setTag(...args);
    throw new Error('timeout');
  } };
  await assert.rejects(promoteReleaseTags(plan, ambiguous, f.persist), (error) => {
    assert.equal(error.receipt.phase, 'incomplete');
    assert.equal(error.receipt.results[0].observed, bom[0].version);
    assert.equal(error.receipt.results[0].state, 'unconfirmed');
    return true;
  });
  assert.equal((await promoteReleaseTags(plan, f.registry, f.persist)).phase, 'complete');
  assert.deepEqual(f.writes, ['@example/a', '@example/b']);
});

test('a failed receipt write cannot send an unrecorded tag update', async () => {
  const f = fixture();
  const plan = await prepareTagPromotion(bom, 'next', f.registry);
  const persist = async (receipt) => {
    if (receipt.results[0].state === 'attempted') throw new Error('disk full');
    return f.persist(receipt);
  };
  await assert.rejects(promoteReleaseTags(plan, f.registry, persist), /do not create/);
  assert.deepEqual(f.writes, []);
});

test('revalidates exact integrity on resume before tag writes', async () => {
  const f = fixture();
  const plan = await prepareTagPromotion(bom, 'next', f.registry);
  f.integrity.set('@example/b', digest('changed'));
  await assert.rejects(promoteReleaseTags(plan, f.registry, f.persist),
    (error) => /integrity mismatch/.test(error.cause.message));
  assert.deepEqual(f.writes, []);
});

test('a final snapshot mismatch cannot issue a complete receipt', async () => {
  const f = fixture();
  const plan = await prepareTagPromotion(bom, 'next', f.registry);
  const drift = { ...f.registry, async setTag(name, version, channel) {
    await f.registry.setTag(name, version, channel);
    if (name === '@example/b') f.tags.set('@example/a', '2.0.0');
  } };
  await assert.rejects(promoteReleaseTags(plan, drift, f.persist), (error) => {
    assert.equal(error.receipt.results[0].state, 'drifted');
    assert.equal(error.receipt.results[0].observed, '2.0.0');
    return true;
  });
  assert.ok(f.receipts.every(({ phase }) => phase !== 'complete'));
});

test('a failed complete receipt is not success and can be retried without more writes', async () => {
  const f = fixture();
  const plan = await prepareTagPromotion(bom, 'next', f.registry);
  const persist = async (receipt) => {
    if (receipt.phase === 'complete') throw new Error('receipt store unavailable');
    return f.persist(receipt);
  };
  await assert.rejects(promoteReleaseTags(plan, f.registry, persist), (error) => {
    assert.equal(error.receipt.phase, 'incomplete');
    assert.equal(error.cause.message, 'receipt store unavailable');
    return true;
  });
  assert.equal((await promoteReleaseTags(plan, f.registry, f.persist)).phase, 'complete');
  assert.deepEqual(f.writes, ['@example/a', '@example/b']);
});
