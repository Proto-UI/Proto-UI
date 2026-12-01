import assert from 'node:assert/strict';

export async function assertAuthoredCreated(page) {
  const child = page.locator('#created-instance > div');
  const read = () => page.evaluate(() => window.ledgerTrace.creation.snapshot());
  const observed = [{ before: 'first input', after: 'ready', phase: 'ready', view: 'first input' }];
  assert.deepEqual(await read(), { phase: 'ready', events: observed });
  assert.equal(await child.innerText(), 'ready');

  await page.evaluate(() => window.ledgerTrace.creation.publish('later input', 1, true));
  assert.equal(await child.isVisible(), false);
  assert.deepEqual(await read(), { phase: 'ready', events: observed });
  await page.evaluate(() => window.ledgerTrace.creation.publish('later input', 1, false));
  assert.equal(await child.isVisible(), true);
  assert.deepEqual(await read(), { phase: 'ready', events: observed });

  await page.evaluate(() => window.ledgerTrace.creation.publish('replacement input', 2, false));
  observed.push({
    before: 'replacement input',
    after: 'ready',
    phase: 'ready',
    view: 'replacement input',
  });
  assert.deepEqual(await read(), { phase: 'ready', events: observed });
  assert.equal(await child.innerText(), 'ready');
}
