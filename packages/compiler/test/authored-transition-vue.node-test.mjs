import assert from 'node:assert/strict';
import test from 'node:test';
import { assertTransitionTaskLifetime } from './fixtures/authored-transition-task-host.mjs';
import { authoredTransitionSource } from './fixtures/authoring-source.mjs';
import { openGeneratedConsumer } from './fixtures/open-vue-consumer.mjs';

for (const runtime of ['vue2', 'vue3']) {
  test(`${runtime} authored Transition retires superseded and ended native timers`, async (t) => {
    const { page, errors } = await openGeneratedConsumer(t, runtime, {
      source: authoredTransitionSource(),
      bindings: {
        'fixture.transition-timer': { module: './transition-timer', export: 'waitTransitionTimer' },
      },
      client: 'transition-client.ts',
      files: [
        [`${runtime}/transition-client.ts.in`, 'transition-client.ts'],
        ['shared/transition-trace.ts.in', 'transition-trace.ts'],
        ['react/transition-timer.ts.in', 'transition-timer.ts'],
      ],
    });
    await assertTransitionTaskLifetime(page);
    const completion = await page.evaluate(async () => {
      const trace = window.transitionTrace;
      trace.enqueueTimer(false);
      await trace.replace('explicit completion', true);
      const dispatch = trace.complete(1);
      const timer = trace.timers().at(-1);
      return { dispatch, timer, effects: trace.effects() };
    });
    assert.equal(completion.dispatch, 'committed');
    assert.deepEqual(completion.timer.reason, { status: 'cancelled' });
    assert.deepEqual(completion.effects, [
      ['abort', 'entered'],
      ['afterEnter', 'entered'],
    ]);
    assert.equal(
      await page.evaluate((id) => window.transitionTrace.settleTimer(id), completion.timer.id),
      true
    );
    await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(resolve)));
    assert.deepEqual(
      await page.evaluate(() => ({
        phase: window.transitionTrace.snapshot().phase,
        effects: window.transitionTrace.effects(),
      })),
      { phase: 'entered', effects: completion.effects }
    );
    assert.deepEqual(errors, []);
  });
}
