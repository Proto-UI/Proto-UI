import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { chromium } from 'playwright-core';
import { authoredSource } from './fixtures/authoring-source.mjs';
import { bundleInputConsumer, emitters } from './fixtures/input-consumer.mjs';

const source = new URL('./fixtures/authoring-traits/controls.proto.ts.txt', import.meta.url);

async function exercise(page) {
  const nested = page.locator('#nested button');
  const single = page.locator('#single button');
  const label = page.getByText('Enable alerts', { exact: true });
  const count = () => page.evaluate(() => window.controls.button.activationCount);
  const facts = () =>
    page.evaluate(() => {
      const { toggle } = window.controls;
      return [toggle.focused, toggle.focusVisible, toggle.pressed, toggle.active];
    });
  const requests = () => page.evaluate(() => window.controls.requests.splice(0));
  const update = (options) => page.evaluate((options) => window.controls.update(options), options);
  const styles = async (node) => (await node.getAttribute('class')).split(' ').sort();
  const focus = (who) =>
    page.evaluate((who) => window.controls[who].focusSelf({ preventScroll: true }), who);
  await nested.waitFor();
  await label.waitFor();
  const labelId = await label.getAttribute('id');
  assert.ok(labelId);
  assert.equal(await nested.getAttribute('aria-labelledby'), labelId);
  assert.equal(await page.getByRole('button', { name: 'Enable alerts' }).count(), 1);
  assert.deepEqual(
    await page
      .locator('.anchor')
      .evaluate((el) => [el.tabIndex, el.getAttribute('role'), el.getAttribute('aria-labelledby')]),
    [-1, null, null]
  );
  await page.keyboard.press('Tab');
  assert.ok(await nested.evaluate((el) => document.activeElement === el));
  assert.deepEqual(await styles(nested), ['base', 'bg-green-500', 'focused', 'visible']);
  await page.keyboard.press('Space');
  assert.equal(await count(), 1);
  assert.equal(await nested.innerText(), 'On');
  assert.equal(await nested.getAttribute('aria-pressed'), 'true');
  assert.deepEqual(await styles(nested), ['active', 'base', 'bg-red-500', 'focused', 'visible']);
  await page.keyboard.press('Enter');
  assert.equal(await count(), 2);
  assert.deepEqual(await styles(nested), ['base', 'bg-green-500', 'focused', 'visible']);
  await page.locator('.anchor').click({ position: { x: 1, y: 1 } });
  assert.equal(await count(), 2);
  assert.deepEqual(await styles(nested), ['base', 'bg-gray-500']);
  await focus('button');
  assert.ok(await nested.evaluate((el) => document.activeElement === el));
  assert.equal(await page.evaluate(() => window.controls.button.focused), false);
  await nested.click();
  assert.equal(await count(), 3);
  assert.equal(await nested.innerText(), 'On');
  await label.click();
  assert.equal(await count(), 4);
  assert.ok(await nested.evaluate((el) => document.activeElement === el));
  await update({ label: 'single' });
  assert.equal(await nested.getAttribute('aria-labelledby'), null);
  assert.equal(await single.getAttribute('aria-labelledby'), await label.getAttribute('id'));
  await label.click();
  assert.equal(await count(), 4);
  assert.deepEqual(await requests(), [true]);
  assert.equal(await single.innerText(), 'On');
  await update({ label: 'single', duplicate: true });
  assert.equal(await label.getAttribute('data-pui-control-label-diagnostic'), 'duplicate-binding');
  assert.equal(await nested.getAttribute('aria-labelledby'), null);
  assert.equal(await single.getAttribute('aria-labelledby'), null);
  await label.click();
  assert.deepEqual(await requests(), []);
  assert.equal(await count(), 4);
  await update({ label: 'single', active: false });
  assert.equal(await label.getAttribute('data-pui-control-label-diagnostic'), null);
  assert.equal(await single.getAttribute('aria-pressed'), 'false');
  await label.click();
  assert.deepEqual(await requests(), [true]);
  assert.equal(await single.innerText(), 'Off');
  await update({ label: 'single', active: true });
  await update({ label: 'single' });
  await single.click();
  assert.deepEqual(await requests(), [false]);
  assert.equal(await single.innerText(), 'Off');
  const ended = () => page.evaluate(() => window.controls.toggle.ended);
  const beforeDisable = await ended();
  const box = await single.boundingBox();
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  assert.equal((await facts())[2], true);
  await update({ label: 'single', disabled: true });
  await page.mouse.move(0, 0);
  await page.mouse.up();
  assert.equal(await ended(), beforeDisable + 1);
  assert.deepEqual(await facts(), [false, false, false, false]);
  assert.equal(await single.getAttribute('aria-disabled'), 'true');
  assert.equal(await single.getAttribute('aria-labelledby'), await label.getAttribute('id'));
  await label.click();
  await focus('toggle');
  assert.deepEqual(await facts(), [false, false, false, false]);
  assert.deepEqual(await requests(), []);
  await update({ label: 'off' });
  assert.equal(await single.getAttribute('aria-labelledby'), null);
  await focus('toggle');
  assert.equal((await facts())[0], true);
  await update({ label: 'off', focusDisabled: true });
  assert.deepEqual(await facts(), [false, false, false, false]);
  assert.deepEqual(await single.evaluate((el) => [el.disabled, el.tabIndex]), [false, -1]);
  await page.locator('#after').focus();
  await page.keyboard.press('Shift+Tab');
  assert.ok(await nested.evaluate((el) => document.activeElement === el));
  await focus('toggle');
  assert.ok(await nested.evaluate((el) => document.activeElement === el));
  await single.click();
  assert.deepEqual(await requests(), [true]);
  assert.deepEqual(await facts(), [false, false, false, true]);
  await update({ label: 'off' });
  await focus('toggle');
  assert.equal((await facts())[0], true);
  await page.locator('#after').focus();
  assert.deepEqual(await facts(), [false, false, false, true]);
  await update({ label: 'nested' });
  assert.equal(await nested.getAttribute('aria-labelledby'), await label.getAttribute('id'));
  assert.deepEqual(
    await page.evaluate(async () => {
      const target = document.querySelector('#nested button');
      const label = document.querySelector('#app span');
      const { button, dispose } = window.controls;
      dispose();
      await Promise.resolve();
      button.focusSelf();
      return [
        target.getAttribute('aria-labelledby'),
        label.getAttribute('id'),
        document.activeElement === target,
      ];
    }),
    [null, null, false]
  );
}

test('带标签的嵌套 Button 与动态 Toggle 在原生宿主上共享焦点并撤回样式', async (t) => {
  const result = authoredSource(source, 'TraitControls');
  assert.equal(result.status, 'produced', JSON.stringify(result.diagnostics));
  const dir = await mkdtemp(path.join(tmpdir(), 'proto-traits-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const browser = await chromium.launch({ executablePath: process.env.PUI_CHROMIUM_EXECUTABLE });
  t.after(() => browser.close());
  for (const host of Object.keys(emitters))
    await t.test(host, async () => {
      const content = await bundleInputConsumer(
        path.join(dir, host),
        host,
        result.component,
        host === 'react' ? 'traits-client.tsx' : 'traits-client.ts',
        'shared/traits.ts'
      );
      const page = await browser.newPage();
      try {
        const errors = [];
        page.on('pageerror', (error) => errors.push(error.message));
        await page.setContent(
          '<style>.anchor { padding: 12px }</style><main id="app"></main><button id="after">After</button>'
        );
        await page.addScriptTag({ content });
        await exercise(page);
        assert.deepEqual(errors, []);
      } finally {
        await page.close();
      }
    });
});

test('native React Label focus detachment retires Button and Toggle activation', async (t) => {
  const result = authoredSource(source, 'TraitControls');
  assert.equal(result.status, 'produced', JSON.stringify(result.diagnostics));
  const dir = await mkdtemp(path.join(tmpdir(), 'proto-traits-detach-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const browser = await chromium.launch({ executablePath: process.env.PUI_CHROMIUM_EXECUTABLE });
  t.after(() => browser.close());
  const content = await bundleInputConsumer(
    path.join(dir, 'react'),
    'react',
    result.component,
    'traits-client.tsx',
    'shared/traits.ts'
  );
  for (const kind of ['button', 'toggle']) {
    const page = await browser.newPage();
    const errors = [];
    page.on('pageerror', (error) => errors.push(error.message));
    try {
      await page.setContent('<main id="app"></main>');
      await page.addScriptTag({ content });
      if (kind === 'toggle')
        await page.evaluate(() => window.controls.update({ label: 'single', active: false }));
      const selector = kind === 'toggle' ? '#single button' : '#nested button';
      await page.waitForFunction(
        (selector) => document.querySelector(selector)?.getAttribute('aria-labelledby') !== null,
        selector
      );
      const label = page.getByText('Enable alerts', { exact: true });
      await label.waitFor();
      const snapshot = () =>
        page.evaluate((kind) => {
          const { button, toggle, requests } = window.controls;
          return kind === 'toggle'
            ? [toggle.active, requests.slice()]
            : [button.activationCount, requests.slice()];
        }, kind);
      const before = await snapshot();
      await page.evaluate((selector) => {
        const target = document.querySelector(selector);
        target.addEventListener(
          'focus',
          () => {
            const id = target.getAttribute('aria-labelledby');
            if (id) document.getElementById(id)?.remove();
          },
          { once: true }
        );
      }, selector);
      await label.click();
      await page.evaluate(
        () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)))
      );
      assert.deepEqual(await snapshot(), before, kind);
      assert.deepEqual(errors, []);
    } finally {
      await page.close();
    }
  }
});
