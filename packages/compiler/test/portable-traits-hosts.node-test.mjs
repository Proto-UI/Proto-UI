import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { chromium } from 'playwright-core';
import { analyzeComponent } from '@proto.ui/compiler/middle';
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
      const label = document.getElementById(target.getAttribute('aria-labelledby'));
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

test('a non-surface trigger cannot retain a declared native button focus stop', () => {
  const result = authoredSource(source, 'TraitControls');
  assert.equal(result.status, 'produced', JSON.stringify(result.diagnostics));
  const button = result.component.components.find((body) => body.name === 'Button');
  button.rootSurface.resolution = { kind: 'declared', tag: 'button' };
  for (const emit of Object.values(emitters)) {
    assert.throws(
      () => emit(result.component),
      (error) => {
        assert.equal(error.code, 'host-lowering');
        assert.match(error.message, /shared focus and accessibility projection/);
        assert.equal(error.bindings[0], button.id);
        return true;
      }
    );
  }
});

test('logical trigger grouping ignores native template wrappers and Root Surface tags', async (t) => {
  const result = authoredSource(source, 'TraitControls');
  assert.equal(result.status, 'produced', JSON.stringify(result.diagnostics));
  const dir = await mkdtemp(path.join(tmpdir(), 'proto-traits-shape-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const browser = await chromium.launch({ executablePath: process.env.PUI_CHROMIUM_EXECUTABLE });
  t.after(() => browser.close());
  for (const shape of ['wrapped-trigger', 'native-template-only']) {
    const ir = structuredClone(result.component);
    const button = ir.components.find((body) => body.name === 'Button');
    button.rootSurface.resolution = { kind: 'declared', tag: 'section' };
    const toggle = ir.components.find((body) => body.name === 'Toggle');
    for (const body of [button, toggle]) {
      body.connections.push({
        event: 'host:dblclick',
        fn: body.capabilities.find((cap) => cap.kind === 'accessible').callback,
        source: body.source,
      });
    }
    // Native template structure is not a logical Prototype boundary. In particular,
    // a native button cannot make the outer Prototype a non-leaf trigger member.
    const children = button.view.kind === 'fragment' ? button.view.children : [button.view];
    if (shape === 'native-template-only') {
      // Keep the independently mounted Toggle in the module's logical catalog,
      // but no longer as Button's direct child.
      const child = children[0];
      ir.behaviors.push(button.behaviors.find((fn) => fn.binding.id === child.key));
      ir.view.children.push({ ...child, props: [] });
    }
    button.view = {
      kind: 'element',
      tag: shape === 'wrapped-trigger' ? 'div' : 'button',
      source: button.view.source,
      children: shape === 'wrapped-trigger' ? children : [],
    };
    for (const host of Object.keys(emitters)) {
      await t.test(`${shape}: ${host}`, async () => {
        const unit = analyzeComponent(ir, host);
        assert.equal(unit.bodies.get(ir.id).triggerChild, undefined);
        assert.equal(
          unit.bodies.get(button.id).triggerChild,
          shape === 'wrapped-trigger'
            ? ir.components.find((body) => body.name === 'Toggle').id
            : undefined
        );
        const content = await bundleInputConsumer(
          path.join(dir, shape, host),
          host,
          ir,
          host === 'react' ? 'traits-client.tsx' : 'traits-client.ts',
          'shared/traits.ts'
        );
        const page = await browser.newPage();
        const errors = [];
        page.on('pageerror', (error) => errors.push(error.message));
        try {
          await page.setContent(
            '<style>.anchor { padding: 12px }</style><main id="app"></main><button id="after">After</button>'
          );
          await page.addScriptTag({ content });
          const root = page.locator('#nested > section[data-pui-root-layout]');
          assert.equal(await root.count(), 1);
          if (shape === 'wrapped-trigger') {
            const template = root.locator(':scope > div');
            assert.equal(await template.count(), 1);
            // A declared WC child keeps its unavoidable custom-element shell.
            const leaf = template.locator(
              host === 'web-components'
                ? ':scope > * > button[data-pui-root-layout]'
                : ':scope > button[data-pui-root-layout]'
            );
            assert.equal(await leaf.count(), 1);
            assert.equal(await root.getAttribute('role'), null);
            assert.equal(await root.evaluate((node) => node.tabIndex), -1);
            const label = page.getByText('Enable alerts', { exact: true });
            assert.equal(
              await leaf.getAttribute('aria-labelledby'),
              await label.getAttribute('id')
            );
            await root.click({ position: { x: 1, y: 1 } });
            assert.equal(await page.evaluate(() => window.controls.button.activationCount), 0);
            assert.equal(await leaf.innerText(), 'Off');
            await leaf.click();
            assert.equal(await page.evaluate(() => window.controls.button.activationCount), 1);
            assert.equal(await leaf.innerText(), 'On');
            // Host events stay on each member's own resolved Root Surface, even
            // when semantic press, Focus and control-label consume group roles.
            await root.dispatchEvent('dblclick', { bubbles: false });
            assert.equal(await page.evaluate(() => window.controls.button.activationCount), 2);
            assert.equal(await leaf.innerText(), 'On');
            await leaf.dispatchEvent('dblclick', { bubbles: false });
            assert.equal(await page.evaluate(() => window.controls.button.activationCount), 2);
            assert.equal(await leaf.innerText(), 'Off');
            await page.evaluate(() => window.controls.button.focusSelf());
            assert.ok(await leaf.evaluate((node) => document.activeElement === node));
            assert.equal(await page.evaluate(() => window.controls.button.focused), false);
            await page.evaluate(() => window.controls.dispose());
          } else {
            assert.equal(await root.getAttribute('role'), 'button');
            assert.equal(await root.evaluate((node) => node.tabIndex), 0);
            const template = root.locator(':scope > button');
            assert.equal(await template.getAttribute('data-pui-root-layout'), null);
            assert.equal(await template.getAttribute('role'), null);
            assert.equal(await template.getAttribute('aria-labelledby'), null);
            await root.click({ position: { x: 1, y: 1 } });
            assert.equal(await page.evaluate(() => window.controls.button.activationCount), 1);
            await page.getByText('Enable alerts', { exact: true }).click();
            assert.equal(await page.evaluate(() => window.controls.button.activationCount), 2);
            assert.ok(await root.evaluate((node) => document.activeElement === node));
            assert.equal(await page.evaluate(() => window.controls.button.focused), true);
            await page.evaluate(() => window.controls.dispose());
          }
          assert.deepEqual(errors, []);
        } finally {
          await page.close();
        }
      });
    }
  }
});
