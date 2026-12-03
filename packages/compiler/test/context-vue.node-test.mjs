import assert from 'node:assert/strict';
import test from 'node:test';
import {
  authoredContextCommitSource,
  authoredContextSource,
} from './fixtures/authoring-source.mjs';
import { openVueConsumer } from './fixtures/open-vue-consumer.mjs';

test('Vue 3 prints Context as provide and inject, and a consumer follows its logical provider', async (t) => {
  const { page, errors } = await openVueConsumer(t, 'vue3', {
    source: authoredContextSource(),
    client: 'context-client.ts',
    files: [['vue3/context-client.ts.in', 'context-client.ts']],
  });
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
