import assert from 'node:assert/strict';
import test from 'node:test';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { chromium } from 'playwright-core';
import { build } from 'esbuild';
import { fileURLToPath } from 'node:url';
import { authoredSource } from './fixtures/authoring-source.mjs';
import { bundleInputConsumer, emitters } from './fixtures/input-consumer.mjs';

const source = new URL('./fixtures/authoring-overlay/overlay.proto.ts.txt', import.meta.url);
const settle = (page) =>
  page.evaluate(
    () => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)))
  );
async function update(page, patch) {
  await page.evaluate((p) => window.update(p), patch);
  await settle(page);
}
const focus = (page) => page.evaluate(() => document.activeElement?.textContent);
const portals = (page) =>
  page.locator(
    'body > section.layer, body > span > section.layer, #destination > section.layer, #destination > span > section.layer'
  );
async function trace(page) {
  const button = (name) => page.getByRole('button', { name, exact: true });
  const key = async (k) => {
    await page.keyboard.press(k);
    await settle(page);
  };
  const edge = button('edge opener');
  await edge.evaluate((node) =>
    Object.assign(node.style, { position: 'fixed', bottom: '0px', right: '0px' })
  );
  assert.equal(await page.evaluate(() => window.sampleLog.length), 0);
  await edge.click();
  await settle(page);
  assert.equal(await focus(page), 'edge content');
  assert.equal(await portals(page).locator('i').textContent(), 'edge opener');
  assert.equal(await portals(page).getAttribute('role'), 'dialog');
  for (const reducedMotion of ['reduce', 'no-preference']) {
    await page.emulateMedia({ reducedMotion });
    await settle(page);
    assert.equal(
      await portals(page).evaluate((node) => node.classList.contains('motion-off')),
      reducedMotion === 'reduce'
    );
  }
  const sample = await page.evaluate(() => window.sampleLog.at(-1));
  assert.equal(sample.placement, 'top');
  assert.equal(sample.anchored, true);
  assert.ok(sample.generation >= 1 && sample.revision >= 0);
  const box = await portals(page).boundingBox(),
    anchor = await edge.boundingBox();
  assert.ok(
    Math.abs(box.x - sample.x) < 1 &&
      Math.abs(box.y - sample.y) < 1 &&
      box.y + box.height <= anchor.y - 4
  );
  assert.ok(box.x + box.width <= page.viewportSize().width - 7);
  await edge.evaluate((n) => (n.style.bottom = '250px'));
  await page.evaluate(() => window.dispatchEvent(new Event('resize')));
  await settle(page);
  assert.equal(await page.evaluate(() => window.sampleLog.at(-1).placement), 'bottom');
  await key('Escape');
  assert.equal(await focus(page), 'edge opener');
  assert.equal(await portals(page).count(), 0);
  await update(page, { destination: 'destination', exitMs: 80 });
  await edge.click();
  await settle(page);
  assert.equal(await page.locator('#destination .layer').count(), 1);
  await page.locator('#outside').click();
  await settle(page);
  assert.ok((await page.locator('.reason').allTextContents()).includes('outside.press'));
  await page.waitForFunction(() => !document.querySelector('#destination .layer'));
  assert.equal(await portals(page).count(), 0);
  await update(page, { destination: '', exitMs: 0 });
  await edge.click();
  await settle(page);
  await page.locator('#outside').focus();
  await settle(page);
  assert.ok((await page.locator('.reason').allTextContents()).includes('focus.outside'));
  assert.equal(await portals(page).count(), 0);
  await button('outer opener').click();
  await settle(page);
  assert.equal(await focus(page), 'first');
  await key('Shift+Tab');
  assert.equal(await focus(page), 'last');
  await key('Tab');
  assert.equal(await focus(page), 'first');
  await page.locator('#outside').focus();
  assert.equal(await focus(page), 'first');
  await button('inner opener').click();
  await settle(page);
  assert.equal(await portals(page).count(), 2);
  assert.equal(await focus(page), 'inside');
  await button('inside').click();
  assert.equal(await portals(page).count(), 2);
  const labels = await portals(page).locator('i').allTextContents();
  assert.deepEqual(labels, ['outer opener', 'inner opener']);
  await update(page, { caption: 'renamed opener' });
  assert.equal((await portals(page).locator('i').allTextContents())[0], 'renamed opener');
  await key('Escape');
  assert.equal(await portals(page).count(), 1);
  assert.equal(await focus(page), 'inner opener');
  await key('Escape');
  assert.equal(await portals(page).count(), 0);
  assert.equal(await focus(page), 'renamed opener');
  await button('renamed opener').click();
  await settle(page);
  await button('inner opener').click();
  await settle(page);
  // A real outside press also moves focus. Its default action belongs to the child's dismissal.
  await update(page, { focusDismiss: true });
  await page.locator('#outside').click();
  await settle(page);
  assert.equal(await portals(page).count(), 1);
  assert.equal(await portals(page).locator('.reason').textContent(), 'outside.press');
  await button('inner opener').click();
  await settle(page);
  await update(page, { focusDismiss: false, identity: 1 });
  assert.equal(await portals(page).count(), 1);
  assert.equal(await focus(page), 'first');
  await button('inner opener').click();
  await settle(page);
  await button('inner opener').evaluate((node) => {
    node.disabled = true;
  });
  await key('Escape');
  assert.equal(await portals(page).count(), 1);
  assert.equal(await focus(page), 'first');
  await key('Escape');
  assert.equal(await portals(page).count(), 0);
  for (const [query, match] of [
    ['cafe', 'Café'],
    ['creme', 'Crème Brûlée'],
    ['file', 'ﬁle'],
  ]) {
    await update(page, { query });
    assert.deepEqual(await page.locator('.match').allTextContents(), [match]);
  }
  await edge.click();
  await settle(page);
  await page.evaluate(() => window.dispose());
  await settle(page);
  assert.equal(await portals(page).count(), 0);
  assert.equal(await page.locator('body > span,#destination > span').count(), 0);
}
test('portals retain logical ancestry and arbitrate nested focus, dismissal and filtering', async (t) => {
  const r = authoredSource(source, 'Layers');
  assert.equal(r.status, 'produced', JSON.stringify(r.diagnostics));
  const dir = await mkdtemp(path.join(tmpdir(), 'proto-overlay-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const browser = await chromium.launch({ executablePath: process.env.PUI_CHROMIUM_EXECUTABLE });
  t.after(() => browser.close());
  for (const host of Object.keys(emitters))
    await t.test(host, async () => {
      const content = await bundleInputConsumer(
        path.join(dir, host),
        host,
        r.component,
        host === 'react' ? 'overlay-client.tsx' : 'overlay-client.ts',
        'shared/overlay.ts'
      );
      const page = await browser.newPage({ viewport: { width: 640, height: 480 } });
      page.setDefaultTimeout(3500);
      const errors = [];
      page.on('pageerror', (e) => errors.push(e.stack ?? e.message));
      try {
        await page.setContent(
          '<style>.layer{width:180px;min-height:40px;background:white}</style><main id="app"></main><div id="destination"></div><button id="outside">outside</button>'
        );
        await page.addScriptTag({ content });
        await settle(page);
        assert.deepEqual(errors, []);
        await trace(page);
        assert.deepEqual(errors, []);
      } catch (error) {
        if (errors.length)
          throw new AggregateError([error, ...errors], String(error) + ' ' + errors.join('\n'));
        throw error;
      } finally {
        await page.close();
      }
    });
});

test('focus policies, absolute point placement and opt-in dismissal follow the committed view', async (t) => {
  const bundle = await build({
    stdin: {
      contents: `export { OverlaySurface } from './src/support/overlay.ts';
                 export { ViewGeometry } from './src/support/view-geometry.ts';`,
      resolveDir: fileURLToPath(new URL('../', import.meta.url)),
    },
    bundle: true,
    write: false,
    format: 'iife',
    globalName: 'focusSupport',
  });
  const browser = await chromium.launch({ executablePath: process.env.PUI_CHROMIUM_EXECUTABLE });
  t.after(() => browser.close());
  const page = await browser.newPage({ viewport: { width: 640, height: 480 } });
  t.after(() => page.close());
  await page.setContent(
    '<button id="prior">previous</button><button id="trigger">trigger</button><div id="owner" style="position:relative;left:43px;top:17px;border:2px solid;width:400px;height:200px"><section style="width:40px;height:20px"><button>first</button></section></div>'
  );
  await page.addScriptTag({ content: bundle.outputFiles[0].text });
  const traces = await page.evaluate(() => {
    const { OverlaySurface, ViewGeometry } = window.focusSupport;
    const owner = document.getElementById('owner'),
      trigger = document.getElementById('trigger'),
      prior = document.getElementById('prior'),
      root = owner.querySelector('section');
    const focus = () =>
      document.activeElement === root ? 'container' : document.activeElement.textContent;
    return [
      ['manual', 'previous'],
      ['container', 'previous'],
      ['container', 'none'],
    ].map(([entry, restore]) => {
      const geometry = new ViewGeometry(),
        surface = new OverlaySurface(),
        life = new AbortController();
      const reasons = [],
        samples = [];
      const inputs = {
        open: true,
        shown: true,
        portal: false,
        scope: { entry, restore },
        boundary: {},
        position: { x: 100, y: 90, strategy: 'absolute', align: 'center', placement: 'bottom' },
      };
      prior.focus();
      geometry.attach(root, life.signal);
      surface.attach(
        geometry,
        root,
        owner,
        life.signal,
        () => inputs,
        { trigger: () => [trigger] },
        (r) => reasons.push(r),
        (s) => samples.push(s)
      );
      geometry.publish(1);
      surface.project();
      const before = [focus(), samples.length];
      geometry.commit(1);
      const after = focus(),
        rect = root.getBoundingClientRect(),
        point = [rect.left, rect.top, samples[0].generation, samples[0].revision];
      prior.dispatchEvent(new KeyboardEvent('keydown', { bubbles: true, key: 'Escape' }));
      prior.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }));
      prior.dispatchEvent(new PointerEvent('pointerup', { bubbles: true }));
      trigger.focus();
      inputs.open = false;
      inputs.shown = false;
      surface.project();
      const restored = focus();
      life.abort();
      return { before, after, point, restored, reasons };
    });
  });
  for (const [index, trace] of traces.entries()) {
    assert.deepEqual(trace.before, ['previous', 0]);
    assert.equal(trace.after, index === 0 ? 'previous' : 'container');
    assert.deepEqual(trace.point, [80, 90, 1, 1]);
    assert.equal(trace.restored, index === 2 ? 'trigger' : 'previous');
    assert.deepEqual(trace.reasons, []);
  }
});
