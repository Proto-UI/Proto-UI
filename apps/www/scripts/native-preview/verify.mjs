// Run against the built website, including both real engines. No synthetic
// engine events or forced frame pumps. Use a new context for each cold load.
import assert from 'node:assert/strict';
import { chromium } from 'playwright-core';

const origin = new URL(process.argv[2] ?? 'http://127.0.0.1:4321');
const browser = await chromium.launch({
  executablePath: process.env.PUI_CHROMIUM_EXECUTABLE,
  args:
    process.env.PUI_SWIFTSHADER === '1'
      ? ['--use-angle=swiftshader', '--enable-unsafe-swiftshader']
      : [],
});

try {
  const page = await browser.newPage({ locale: 'en-US', viewport: { width: 1360, height: 900 } });
  await page.addInitScript(() => {
    window.nativeSignals = [];
    addEventListener('message', ({ data }) => {
      if (data?.type === 'proto-ui:native-preview' && data.event === 'signal')
        window.nativeSignals.push(data);
    });
  });
  /** Waits until the parts of the frame have reported `count` signals, and returns the last. */
  const signals = async (count) => {
    await page.waitForFunction((n) => window.nativeSignals.length >= n, count);
    const seen = await page.evaluate(() => window.nativeSignals);
    assert.equal(seen.length, count, 'one signal for each activation');
    return seen.at(-1);
  };
  const errors = [];
  const downloads = new Set();
  page.on('pageerror', (err) => errors.push(err.message));
  page.on('request', (request) => {
    const path = new URL(request.url()).pathname;
    if (path.startsWith('/native-preview/')) downloads.add(path);
  });
  // Exercise the real entry point at the four-column breakpoint. The old
  // fragmented flex flow could crash during custom element upgrades. Checking
  // only the first screen also missed a full column of blank space below it.
  await page.goto(new URL('/en/', origin).href);
  const gallery = page.locator('[data-home-showcase][data-runner-state="ready"]');
  await gallery.waitFor();
  const layout = await gallery.locator('[data-home-gallery-stage]').evaluate((stage) => {
    const cards = Array.from(stage.querySelectorAll('[data-gallery-demo]'));
    const boxes = cards.map((card) => card.getBoundingClientRect());
    const bottom = Math.max(...boxes.map((box) => box.bottom));
    const gap = Math.max(...cards.map((card) => parseFloat(getComputedStyle(card).marginBottom)));
    return {
      count: cards.length,
      columns: new Set(boxes.map((box) => Math.round(box.left))).size,
      tail: stage.getBoundingClientRect().bottom - bottom,
      gap,
    };
  });
  assert.equal(layout.count, 17);
  assert.equal(layout.columns, 4);
  assert(layout.tail >= -1 && layout.tail <= layout.gap + 1, 'unexpected gallery height');
  assert.equal(downloads.size, 0, 'homepage must not load native engines');
  await page
    .locator('a[href="/en/ui-libraries/liquid-glass/toggle/#wasm-preview"]:visible')
    .click();
  const panel = page.locator('#wasm-preview [data-previewer-id]');
  const tab = (id) => panel.locator(`[data-runtime-tab="${id}"]`);
  const selected = (id) =>
    panel.evaluate((root, target) => root.__previewer__?.getCurrentRuntime() === target, id);
  await tab('wc').waitFor();
  await page.waitForFunction(
    () =>
      document
        .querySelector('#wasm-preview [data-previewer-id]')
        ?.__previewer__?.getCurrentRuntime() === 'wc'
  );
  assert.equal(downloads.size, 0, 'Wasm must stay out of a cold Web preview');
  const preference = () =>
    page.evaluate(() => localStorage.getItem('preferred-prototypes-adapter'));
  for (const target of ['flutter', 'gpui']) {
    const original = await preference();
    const frame = panel.locator(`iframe[data-native-preview="${target}"]`);
    const start = await page.evaluate(() => performance.now());
    await tab(target).click();
    await panel.locator('iframe[data-ready]').waitFor({ timeout: 65000 });
    const ready = await page.evaluate(() => performance.now());
    assert.equal(await selected(target), true);
    assert.equal(await preference(), original);
    const document = frame.contentFrame().locator('html');
    const material = (value) =>
      frame.contentFrame().locator(`html[data-material="${value}"]`).waitFor({ state: 'attached' });
    await material('glass');
    const resources = await document.evaluate(() =>
      ['navigation', 'resource']
        .flatMap((kind) => performance.getEntriesByType(kind))
        .map((entry) => ({
          path: new URL(entry.name).pathname,
          bytes: entry.decodedBodySize,
          encoded: entry.encodedBodySize,
        }))
    );
    assert(resources.some(({ path, bytes }) => path.endsWith('.wasm') && bytes > 0));
    assert(resources.every(({ path }) => path.startsWith(`/native-preview/${target}/`)));
    if (target === 'flutter') assert(![...downloads].some((path) => path.includes('/gpui/')));
    let presses = 0;
    const active = async (value) => {
      const signal = await signals(++presses);
      assert.equal(signal.name, 'activeChange');
      assert.deepEqual(signal.detail, { active: value });
    };
    await page.evaluate(() => (window.nativeSignals.length = 0));
    await frame.click();
    await active(true);
    await panel.locator('[data-preview-segments="glassLevel"] [data-value="off"]').click();
    await frame
      .contentFrame()
      .locator('html[data-material]:not([data-material="glass"])')
      .waitFor({ state: 'attached' });
    await panel.locator('[data-preview-segments="glassLevel"] [data-value="auto"]').click();
    await material('glass');
    // The selection has survived both changes of the material.
    await frame.click();
    await active(false);
    await page.keyboard.press('Space');
    await active(true);
    await page.setViewportSize({ width: 390, height: 844 });
    // A desktop selection must still be visible when the viewport narrows.
    // Checking before a locator click prevents Playwright auto-scroll masking it.
    const visible = await tab(target).evaluate((trigger) => {
      const list = trigger.closest('[role="tablist"]').getBoundingClientRect();
      const box = trigger.getBoundingClientRect();
      return (
        box.left >= list.left - 1 &&
        box.right <= list.right + 1 &&
        box.top >= list.top - 1 &&
        box.bottom <= list.bottom + 1
      );
    });
    assert(visible, target + ' clipped by mobile tablist');
    await frame.scrollIntoViewIfNeeded();
    await frame.click();
    await active(false);
    assert(await panel.evaluate((root) => root.getBoundingClientRect().right <= innerWidth));
    await page.setViewportSize({ width: 1360, height: 900 });
    await tab('wc').click();
    await frame.waitFor({ state: 'detached' });
    await page.waitForFunction(
      () =>
        document
          .querySelector('#wasm-preview [data-previewer-id]')
          ?.__previewer__?.getCurrentRuntime() === 'wc'
    );
    console.log(
      JSON.stringify({
        target,
        component: 'toggle',
        firstFrameMs: Math.round(ready - start),
        bytes: resources.reduce((n, r) => n + r.bytes, 0),
        encoded: resources.reduce((n, r) => n + r.encoded, 0),
        resources,
      })
    );
  }
  // The demo is a column in the middle of the frame: the button, a gap of 8px and a text of 22px.
  const press = async (frame) => {
    const { width, height } = await frame.boundingBox();
    await frame.click({ position: { x: width / 2, y: (height - 8 - 22) / 2 } });
  };
  // Both routes use the same engine files. Open the second component in
  // this context to exercise reuse without giving a warm load a cold label.
  downloads.clear();
  await page.goto(new URL('/zh-cn/ui-libraries/liquid-glass/button/#wasm-preview', origin).href);
  await tab('wc').waitFor();
  const share = panel.getByText('Share', { exact: true }).first();
  await share.click();
  await panel.getByText('已触发 1 次', { exact: true }).waitFor();
  assert.equal(downloads.size, 0, 'Web Button must not request either engine');
  for (const target of ['flutter', 'gpui']) {
    downloads.clear();
    const frame = panel.locator(`iframe[data-native-preview="${target}"][data-ready]`);
    const start = await page.evaluate(() => performance.now());
    await tab(target).click();
    await frame.waitFor({ timeout: 65000 });
    const elapsed = await page.evaluate(() => performance.now());
    assert.equal(
      new URL(await frame.getAttribute('src')).searchParams.get('demo'),
      'demo-liquid-glass-button-targets'
    );
    const material = frame.contentFrame().locator('html[data-material="glass"]');
    await material.waitFor({ state: 'attached' });
    assert([...downloads].every((path) => path.startsWith(`/native-preview/${target}/`)));
    await page.evaluate(() => (window.nativeSignals.length = 0));
    // The demo counts on its own text, so the picture changes with each activation.
    const before = await frame.screenshot();
    await press(frame);
    assert.equal((await signals(1)).name, 'click');
    await page.keyboard.press('Space');
    await signals(2);
    assert(!before.equals(await frame.screenshot()), 'the demo shows its count');
    await panel.locator('[data-preview-segments="glassLevel"] [data-value="off"]').click();
    await material.waitFor({ state: 'detached' });
    await panel.locator('[data-preview-segments="glassLevel"] [data-value="auto"]').click();
    await material.waitFor({ state: 'attached' });
    await press(frame);
    await signals(3);
    await tab('wc').click();
    await frame.waitFor({ state: 'detached' });
    await panel.getByText('已触发 0 次', { exact: true }).waitFor();
    console.log(
      JSON.stringify({ target, component: 'button', repeatEngineMs: Math.round(elapsed - start) })
    );
  }
  assert.deepEqual(errors, []);
} finally {
  await browser.close();
}
