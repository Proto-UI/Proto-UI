import assert from 'node:assert/strict';

export async function assertAuthoredToggle(page) {
  const controlled = page.locator('#controlled-toggle').getByRole('button');
  const local = page.locator('#local-toggle').getByRole('button');
  const read = () => page.evaluate(() => window.ledgerTrace.toggle.snapshot());
  const publish = (active, disabled = false) =>
    page.evaluate(
      ([active, disabled]) => window.ledgerTrace.toggle.publishControlled(active, disabled),
      [active, disabled]
    );

  const requests = [];
  async function expectControlled(active, disabled = false) {
    assert.deepEqual((await read()).controlled, { active, disabled, requests });
    assert.equal(await controlled.innerText(), active ? 'On' : 'Off');
  }

  await expectControlled(false);
  for (let click = 0; click < 2; click += 1) {
    await controlled.click();
    requests.push([true, false]);
    await expectControlled(false);
  }
  await publish(false);
  await expectControlled(false);
  await publish(true);
  await expectControlled(true);
  await controlled.click();
  requests.push([false, true]);
  await expectControlled(true);
  await publish(true, true);
  await controlled.click({ force: true });
  await expectControlled(true, true);

  assert.deepEqual((await read()).local, { active: true, requests: [] });
  assert.equal(await local.innerText(), 'On');
  await local.click();
  assert.deepEqual((await read()).local, { active: false, requests: [[false, false]] });
  assert.equal(await local.innerText(), 'Off');
  await local.click();
  await page.evaluate(() => window.ledgerTrace.toggle.publishDefault(false));
  assert.deepEqual((await read()).local, {
    active: true,
    requests: [
      [false, false],
      [true, true],
    ],
  });
  assert.equal(await local.innerText(), 'On');
  assert.deepEqual(await page.evaluate(() => window.ledgerTrace.toggle.keepAlive()), {
    hidden: { connected: false, active: true, requests: [] },
    explicit: 'committed',
    sameHandle: true,
    connected: true,
    active: true,
    requests: [
      [false, false],
      [true, true],
    ],
  });
}
