import assert from 'node:assert/strict';

export async function assertAuthoredModelSwitch(page) {
  const controlled = page.locator('#model-switch-controlled').getByRole('button');
  const autoModel = page.locator('#model-switch-bound').getByRole('button');
  const read = () => page.evaluate(() => window.ledgerTrace.modelSwitch.snapshot());
  const publish = (active, disabled = false) =>
    page.evaluate(
      ([active, disabled]) => window.ledgerTrace.modelSwitch.publishControlled(active, disabled),
      [active, disabled]
    );
  const activateByHandle = () =>
    page.evaluate(() => window.ledgerTrace.modelSwitch.activateControlled());

  assert.deepEqual(await read(), {
    controlled: { active: false, disabled: false, updates: [] },
    bound: { owner: true, active: true, updates: [] },
  });
  assert.equal(await controlled.innerText(), 'Off');
  assert.equal(await autoModel.innerText(), 'On');

  // Delaying or rejecting a v-model request leaves the actual state unchanged.
  await controlled.click();
  assert.equal(await activateByHandle(), 'committed');
  assert.deepEqual((await read()).controlled, {
    active: false,
    disabled: false,
    updates: [
      [true, false],
      [true, false],
    ],
  });
  assert.equal(await controlled.innerText(), 'Off');

  // Publishing owner input updates both the projection and DOM.
  await publish(true, false);
  assert.deepEqual((await read()).controlled, {
    active: true,
    disabled: false,
    updates: [
      [true, false],
      [true, false],
    ],
  });
  assert.equal(await controlled.innerText(), 'On');

  // Standard two-way host model binding commits only when the owner updates its bound value.
  await autoModel.click();
  assert.deepEqual((await read()).bound, {
    owner: false,
    active: false,
    updates: [[false, true]],
  });
  assert.equal(await autoModel.innerText(), 'Off');
  await autoModel.click();
  assert.deepEqual((await read()).bound, {
    owner: true,
    active: true,
    updates: [
      [false, true],
      [true, false],
    ],
  });
  assert.equal(await autoModel.innerText(), 'On');
}
