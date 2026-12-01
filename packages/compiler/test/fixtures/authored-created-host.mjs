import assert from 'node:assert/strict';

export async function assertAuthoredCreated(page) {
  const child = page.locator('#created-instance > div');
  const read = () => page.evaluate(() => window.ledgerTrace.creation.snapshot());
  const creationEvents = (seed) => [
    { before: seed, after: 'ready', phase: 'ready', view: seed },
    { before: 'ready', after: 'settled', phase: 'settled', view: seed },
  ];
  const observed = creationEvents('first input');
  assert.deepEqual(await read(), { phase: 'settled', events: observed });
  assert.equal(await child.innerText(), 'settled');

  await page.evaluate(() => window.ledgerTrace.creation.publish('later input', 1, true));
  assert.equal(await child.isVisible(), false);
  assert.deepEqual(await read(), { phase: 'settled', events: observed });
  await page.evaluate(() => window.ledgerTrace.creation.publish('later input', 1, false));
  assert.equal(await child.isVisible(), true);
  assert.deepEqual(await read(), { phase: 'settled', events: observed });

  await page.evaluate(() => window.ledgerTrace.creation.publish('replacement input', 2, false));
  observed.push(...creationEvents('replacement input'));
  assert.deepEqual(await read(), { phase: 'settled', events: observed });
  assert.equal(await child.innerText(), 'settled');
}
