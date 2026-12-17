import assert from 'node:assert/strict';
import test from 'node:test';
import {
  authoredContextCommitSource,
  authoredContextSource,
} from './fixtures/authoring-source.mjs';
import { openVueConsumer } from './fixtures/open-vue-consumer.mjs';

const retained = {
  before: 'kept / kept',
  initial: 'kept',
  detached: 'detached',
  afterInitial: 'kept',
  current: 'detached',
  shown: 'kept / detached',
  same: true,
};

function assertRetainedContextCode(code, liveRead) {
  assert.doesNotMatch(code, /@proto\.ui\/runtime|FieldStore/);
  assert.match(code, /const st_initial: string = i_readText\(\);/);
  assert.equal(code.split('const fn_text = (): string => st_initial;').length, 2);
  assert.equal(code.split(liveRead).length, 2);
}

test('Vue 3 prints Context as provide and inject, and a consumer follows its logical provider', async (t) => {
  const { page, errors, generated } = await openVueConsumer(t, 'vue3', {
    source: authoredContextSource(),
    client: 'context-client.ts',
    files: [['vue3/context-client.ts.in', 'context-client.ts']],
  });
  assertRetainedContextCode(
    generated.get('LevelOwner'),
    'const fn_readText_2 = (): string => ctx_level();'
  );
  await page.waitForFunction(() => window.contextTrace !== undefined);
  const missing = [['missing-provider', 'level']];
  assert.deepEqual(await page.evaluate(() => window.contextTrace), {
    initial: 'first / first',
    select: 'committed',
    selected: 'first / second',
    teleported: 'outer / outer',
    handle: 'next',
    watched: ['next'],
    followed: 'outer / next',
    retained,
    missing,
    mislabeled: missing,
  });
  assert.deepEqual(errors, []);
});

test('a Vue 3 consumer never reads a provided value between two writes of one commit', async (t) => {
  const { page, errors } = await openVueConsumer(t, 'vue3', {
    source: authoredContextCommitSource(),
    client: 'context-commit-client.ts',
    files: [['vue3/context-commit-client.ts.in', 'context-commit-client.ts']],
  });
  await page.waitForFunction(() => window.commitTrace !== undefined);
  assert.deepEqual(await page.evaluate(() => window.commitTrace), {
    readers: 1,
    initial: 'a..a',
    move: 'committed',
    seen: ['b..b'],
    moved: 'b..b',
  });
  assert.deepEqual(errors, []);
});

test('Vue 2.6 prints Context as provide and inject options, and a consumer follows its provider', async (t) => {
  const { page, errors, generated } = await openVueConsumer(t, 'vue2', {
    source: authoredContextSource(),
    also: [authoredContextCommitSource()],
    client: 'context-client.ts',
    files: [['vue2/context-client.ts.in', 'context-client.ts']],
  });
  assertRetainedContextCode(
    generated.get('LevelOwner'),
    'const fn_readText_2 = (): string => $vm.ctx_level();'
  );
  await page.waitForFunction(() => window.contextTrace !== undefined);
  const missing = ['missing-provider', 'level'];
  assert.deepEqual(await page.evaluate(() => window.contextTrace), {
    initial: 'first / first',
    select: 'committed',
    selected: 'first / second',
    provided: 'outer / outer',
    handle: 'next',
    watched: ['next'],
    followed: 'outer / next',
    retained,
    missing,
    mislabeled: missing,
    move: 'committed',
    seen: ['b..b'],
    moved: 'b..b',
  });
  assert.deepEqual(errors, []);
});

test('Vue KeepAlive Context regression fails if visibleLevel freezes to the initial snapshot', async (t) => {
  for (const [runtime, liveRead] of [
    ['vue3', 'const fn_readText_2 = (): string => ctx_level();'],
    ['vue2', 'const fn_readText_2 = (): string => $vm.ctx_level();'],
  ]) {
    const { page, errors } = await openVueConsumer(t, runtime, {
      source: authoredContextSource(),
      also: runtime === 'vue2' ? [authoredContextCommitSource()] : [],
      client: 'context-client.ts',
      files: [[`${runtime}/context-client.ts.in`, 'context-client.ts']],
      transform(code, name) {
        if (name !== 'LevelOwner') return code;
        assert.equal(code.split(liveRead).length, 2);
        return code.replace(liveRead, 'const fn_readText_2 = (): string => st_initial;');
      },
    });
    await page.waitForFunction(() => window.contextTrace !== undefined);
    const trace = await page.evaluate(() => window.contextTrace);
    assert.deepEqual(trace.retained, { ...retained, shown: 'kept / kept' }, runtime);
    assert.notDeepEqual(trace.retained, retained, runtime);
    assert.deepEqual(errors, [], runtime);
  }
});
