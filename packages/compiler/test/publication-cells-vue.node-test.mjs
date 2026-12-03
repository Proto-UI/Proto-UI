import assert from 'node:assert/strict';
import test from 'node:test';
import { authoredTransitionSource } from './fixtures/authoring-source.mjs';
import { openVueConsumer } from './fixtures/open-vue-consumer.mjs';

test('a synchronous Vue watcher on the handle sees only committed states', async (t) => {
  for (const runtime of ['vue3', 'vue2']) {
    const { page, errors } = await openVueConsumer(t, runtime, {
      source: authoredTransitionSource(),
      bindings: {
        'fixture.transition-timer': { module: './transition-timer', export: 'waitTransitionTimer' },
      },
      client: 'publication-client.ts',
      files: [
        [`${runtime}/publication-client.ts.in`, 'publication-client.ts'],
        ['react/transition-timer.ts.in', 'transition-timer.ts'],
      ],
    });
    await page.waitForFunction(() => window.publications !== undefined);
    // `enter` and `leave` each write the generation and the phase. A watcher that
    // runs inside a write would see `1:closed` and `2:entering` between them.
    assert.deepEqual(
      await page.evaluate(() => window.publications),
      ['0:closed', '1:entering', '2:leaving'],
      runtime
    );
    assert.deepEqual(errors, [], runtime);
  }
});
