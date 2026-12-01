import assert from 'node:assert/strict';

export async function assertTransitionTaskLifetime(page) {
  const snapshot = async (phase, generation) => {
    const observed = await page.evaluate(() => window.transitionTrace.snapshot());
    assert.deepEqual(
      { phase: observed.phase, generation: observed.generation, text: observed.text },
      { phase, generation, text: phase }
    );
  };
  const timer = (id) =>
    page.evaluate((id) => window.transitionTrace.timers().find((timer) => timer.id === id), id);
  const settle = async (id) => {
    assert.equal(await page.evaluate((id) => window.transitionTrace.settleTimer(id), id), true);
    await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(resolve)));
  };

  await page.evaluate(async () => {
    window.transitionTrace.enqueueTimer(false);
    await window.transitionTrace.mount(true, 'first');
  });
  await snapshot('entering', 1);
  assert.deepEqual(
    await page.evaluate(() =>
      window.transitionTrace
        .timers()
        .map(({ generation, kind, state }) => [generation, kind, state])
    ),
    [[1, 'enter', 'pending']]
  );
  assert.equal(await page.evaluate(() => window.transitionTrace.enter()), 'committed');
  await snapshot('entering', 2);
  assert.equal((await timer(2)).state, 'pending');
  assert.deepEqual((await timer(1)).reason, { status: 'superseded' });
  await settle(1);
  await snapshot('entering', 2);
  await settle(2);
  await snapshot('entered', 2);

  await page.evaluate(async () => {
    window.transitionTrace.enqueueTimer(false);
    await window.transitionTrace.replace('retiring', true);
    window.transitionTrace.remember();
    await window.transitionTrace.replace('replacement', true);
  });
  // Both owners start generation 1. Authored generation comparison alone
  // cannot distinguish a late result from a new owner's current timer.
  await snapshot('entering', 1);
  assert.equal((await timer(3)).generation, 1);
  assert.equal((await timer(4)).generation, 1);
  assert.deepEqual((await timer(3)).reason, { status: 'owner-ended' });
  const saved = await page.evaluate(() => window.transitionTrace.callSaved());
  assert.equal(saved.enter, 'disposed');
  assert.equal(saved.readPhase, 'disposed');
  await settle(3);
  await snapshot('entering', 1);
  await settle(4);
  await snapshot('entered', 1);
}
