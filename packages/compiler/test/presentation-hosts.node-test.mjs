import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { chromium } from 'playwright-core';
import { authoredSource } from './fixtures/authoring-source.mjs';
import { bundleInputConsumer, emitters } from './fixtures/input-consumer.mjs';

const source = new URL(
  './fixtures/authoring-presentation/presentation.proto.ts.txt',
  import.meta.url
);
const settle = (page) =>
  page.evaluate(
    () => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)))
  );
const logs = (page, kind) => page.evaluate((k) => window.trace.log[k], kind);
async function update(page, patch) {
  await page.evaluate((p) => window.trace.update(p), patch);
  await settle(page);
}
async function geometry(page) {
  const exact = await logs(page, 'exact');
  assert.deepEqual(
    exact.map((x) => x.requested),
    [0]
  );
  const beforeCommit = await page.evaluate(() => {
    window.trace.advance();
    window.trace.advance();
    return [window.trace.log.exact.length, window.trace.log.later.length];
  });
  assert.deepEqual(beforeCommit, [1, 1]);
  await page.waitForFunction(() =>
    ['exact', 'later'].every((kind) => window.trace.log[kind].at(-1)?.revision === 2)
  );
  for (const kind of ['exact', 'later']) {
    const samples = (await logs(page, kind)).slice(1);
    assert.deepEqual(
      samples.map((x) => [x.requested, x.revision, x.status, x.measurable]),
      [
        [1, 2, kind === 'exact' ? 'superseded' : 'acknowledged', kind !== 'exact'],
        [2, 2, 'acknowledged', true],
      ]
    );
    assert.equal(samples[1].width, 160);
  }
  // An unrelated parent re-render on the already committed revision emits zero duplicate samples.
  const beforeDuplicate = await page.evaluate(() => [
    window.trace.log.exact.length,
    window.trace.log.later.length,
  ]);
  await update(page, { noise: 0 });
  assert.deepEqual(
    await page.evaluate(() => [window.trace.log.exact.length, window.trace.log.later.length]),
    beforeDuplicate
  );
  await page.evaluate(() => {
    document.querySelector('#exact section').style.display = 'none';
    window.trace.advance();
  });
  await settle(page);
  const hidden = (await logs(page, 'exact')).at(-1);
  assert.deepEqual(
    [hidden.status, hidden.measurable, hidden.width, hidden.height],
    ['acknowledged', false, 0, 0]
  );
  await page.evaluate(() => {
    document.querySelector('#exact section').remove();
    window.trace.advance();
  });
  await settle(page);
  const missing = (await logs(page, 'exact')).at(-1);
  assert.deepEqual(
    [missing.requested, missing.status, missing.measurable],
    [4, 'host-unavailable', false]
  );
  // React 与 Vue 的卸载仍按宿主原有父节点执行。
  await page.evaluate(() => {
    const wrapper = document.querySelector('#exact');
    const el = window.exactRoot;
    (wrapper.querySelector('trace-exact') ?? wrapper).append(el);
  });
  await update(page, { identity: 1 });
  assert.equal((await logs(page, 'exact')).at(-1).requested, 0);
  const replacement = await page.evaluate(() => {
    const root = document.querySelector('#exact section');
    return [root !== window.exactRoot, window.exactRoot.isConnected, root.textContent];
  });
  assert.deepEqual(replacement, [true, false, 'other']);
  await page.evaluate(() => window.trace.advance());
  await page.waitForFunction(
    () =>
      document.querySelector('#exact section')?.textContent === 'one' &&
      window.trace.log.exact.at(-1)?.revision === 1
  );
  assert.equal((await logs(page, 'exact')).at(-1).requested, 1);
}
async function gestures(page) {
  const el = page.locator('#axis section');
  await el.evaluate((n) =>
    n.addEventListener('pointerdown', (e) => {
      window.pointer = e.pointerId;
    })
  );
  const box = await el.boundingBox(),
    x = box.x + 20,
    y = box.y + 10;
  const press = async () => {
    await page.mouse.move(x, y);
    await page.mouse.down();
    assert.ok(await el.evaluate((n) => n.hasPointerCapture(window.pointer)));
  };
  await press();
  await page.mouse.move(x + 40, y + 5);
  await page.mouse.up();
  let drag = await logs(page, 'axis');
  assert.deepEqual(
    drag.map((d) => d.phase),
    ['start', 'move', 'end']
  );
  assert.equal(drag[1].deltaX, 0.25);
  await update(page, { reverse: true });
  await press();
  await page.mouse.move(x + 40, y);
  await page.mouse.up();
  drag = await logs(page, 'axis');
  assert.equal(drag.at(-2).totalX, -0.25);
  assert.equal(drag.at(-3).ratioX, 0.875);
  await press();
  await update(page, { disabled: true });
  assert.equal((await logs(page, 'axis')).at(-1).reason, 'disabled');
  await page.mouse.up();
  const before = (await logs(page, 'axis')).length;
  await page.mouse.down();
  await page.mouse.up();
  assert.equal((await logs(page, 'axis')).length, before);
  await update(page, { disabled: false });
  await press();
  await page.evaluate(() => window.dispatchEvent(new Event('blur')));
  await page.mouse.up();
  assert.equal((await logs(page, 'axis')).at(-1).reason, 'blur');
  await press();
  await el.evaluate((n) =>
    n.dispatchEvent(new PointerEvent('pointercancel', { pointerId: window.pointer }))
  );
  await page.mouse.up();
  assert.equal((await logs(page, 'axis')).at(-1).reason, 'pointercancel');
  await press();
  await update(page, { axis: false });
  await page.mouse.up();
  assert.equal((await logs(page, 'axis')).at(-1).reason, 'owner-ended');
}
async function windows(page) {
  const rows = page.locator('#rows section'),
    anchor = page.locator('#anchor section');
  const composedRow = page.locator('#composed [data-window-key="0"]');
  assert.equal(
    await composedRow.evaluate((n) => (n.matches('input') ? n : n.querySelector('input')).value),
    '0'
  );
  const row = rows.locator('[data-window-key="4"]');
  const input = rows.locator('input').filter({ visible: true });
  await rows.evaluate((n) => (n.scrollTop = 40));
  await settle(page);
  await row.evaluate((n) => {
    const el = n.matches('input') ? n : n.querySelector('input');
    el.value = 'edited';
    window.previousRow = n;
    window.previousInput = el;
  });
  await rows.evaluate((n) => (n.scrollTop = 60));
  await settle(page);
  const keys = ['a', 'b', ...Array.from({ length: 40 }, (_, i) => String(i))];
  // 浏览器派发 scroll 前，调用方可以在同一任务里移动阅读位置并前插。
  await anchor.evaluate((node, items) => {
    node.scrollTop = 60;
    return window.trace.update({ items });
  }, keys);
  await settle(page);
  assert.deepEqual(
    await row.evaluate((n) => [
      n === window.previousRow,
      n.contains(window.previousInput),
      window.previousInput.value,
    ]),
    [true, true, 'edited']
  );
  assert.equal(await rows.evaluate((n) => n.scrollTop), 100);
  assert.equal(await anchor.evaluate((n) => n.scrollTop), 100);
  const latest = (await logs(page, 'window')).at(-1);
  assert.ok(latest.available);
  assert.deepEqual(
    latest.keys,
    await rows.locator('[data-window-key]').evaluateAll((ns) => ns.map((n) => n.dataset.windowKey))
  );
  assert.ok(latest.keys.length <= 12);
  await update(page, { position: 1 });
  assert.ok((await logs(page, 'scroll')).includes(false));
  assert.equal(await row.count(), 0);
  await update(page, { items: ['dup', 'dup'] });
  assert.equal((await logs(page, 'window')).at(-1).available, false);
  assert.equal(await input.count(), 0);
  await update(page, { items: keys, position: 0 });
  assert.ok((await logs(page, 'window')).at(-1).available);
  assert.equal(await page.locator('#composed [data-window-key="a"]').count(), 1);
}
async function elementRenderer(page) {
  await page.evaluate(() => {
    const rows = document.querySelector('trace-rows'),
      duplicate = document.createElement('input');
    rows.renderItem = () => duplicate;
  });
  await settle(page);
  assert.equal((await logs(page, 'window')).at(-1).available, false);
  assert.equal(await page.locator('#rows [data-window-key]').count(), 0);
  for (const valid of [true, false, true]) {
    await page.evaluate((ok) => {
      document.querySelector('trace-rows').renderItem = ok
        ? () => document.createElement('input')
        : () => document.createTextNode('bad row');
    }, valid);
    await settle(page);
    assert.equal((await logs(page, 'window')).at(-1).available, valid);
  }
}
async function presence(page, host) {
  await page.clock.install();
  const patch = (p) => page.evaluate((v) => window.trace.update(v), p),
    step = () => page.clock.runFor(32);
  if (host === 'web-components') {
    await page.evaluate(() => {
      const frame = document.createElement('iframe');
      document.body.append(frame);
      const quiet = document.querySelector('trace-quiet');
      window.quietMove = { frame, quiet, child: quiet.querySelector('i') };
      frame.contentDocument.body.append(quiet);
    });
  }
  await patch({ ms: 300, shown: false });
  await step();
  assert.equal((await logs(page, 'presence')).at(-1).phase, 'unmounting');
  assert.equal(await page.locator('#fade section input').count(), 1);
  const quietChild =
    host === 'web-components'
      ? page.frameLocator('iframe').locator('trace-quiet section i')
      : page.locator('#quiet section i');
  assert.equal(await quietChild.count(), 1);
  await patch({ noise: 1 });
  await step();
  await page.clock.runFor(360);
  assert.equal((await logs(page, 'presence')).at(-1).phase, 'absent');
  assert.equal(await page.locator('#fade section input').count(), 0);
  assert.equal(await quietChild.count(), 0);
  if (host === 'web-components') {
    assert.equal(
      await page.evaluate(() => {
        const { frame, child } = window.quietMove;
        return child.parentNode instanceof frame.contentWindow.DocumentFragment;
      }),
      true
    );
  }
  await patch({ shown: true });
  await step();
  if (host === 'web-components') {
    assert.equal(
      await page.evaluate(() => {
        const { frame, quiet, child } = window.quietMove;
        document.getElementById('quiet').append(quiet);
        frame.remove();
        return quiet.querySelector('i') === child;
      }),
      true
    );
  }
  await patch({ shown: false });
  await step();
  await patch({ shown: true });
  await step();
  const before = (await logs(page, 'presence')).length;
  await page.clock.runFor(360);
  assert.deepEqual(
    (await logs(page, 'presence')).slice(before).map((s) => s.phase),
    ['present']
  );
  assert.equal(await page.locator('#fade section input').count(), 1);
  await patch({ shown: false });
  await step();
  const count = (await logs(page, 'presence')).length;
  await page.evaluate(() => window.trace.dispose());
  await page.clock.runFor(500);
  assert.equal((await logs(page, 'presence')).length, count);
}

test('a renderer forwarded to a nested window reserves the host prop only on prop-based hosts', () => {
  const result = authoredSource(source, 'Presentation');
  assert.equal(result.status, 'produced', JSON.stringify(result.diagnostics));
  const ir = result.component;
  const prop = { ...ir.props[0], name: 'renderItem' };
  const conflict = { ...ir, props: [prop] };
  for (const target of ['react', 'web-components']) {
    assert.throws(
      () => emitters[target](conflict),
      (error) => {
        assert.equal(error.code, 'host-name');
        assert.deepEqual(error.source, prop.source);
        assert.deepEqual(error.bindings, [prop.id]);
        assert.match(error.message, /renderItem/);
        return true;
      }
    );
  }
  for (const target of ['vue2', 'vue3']) assert.match(emitters[target](conflict), /renderItem/);
});

test('四个 Web 目标提交几何、手势、键控行与结构过渡', async (t) => {
  const r = authoredSource(source, 'Presentation');
  assert.equal(r.status, 'produced', JSON.stringify(r.diagnostics));
  const dir = await mkdtemp(path.join(tmpdir(), 'proto-presentation-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const browser = await chromium.launch({ executablePath: process.env.PUI_CHROMIUM_EXECUTABLE });
  t.after(() => browser.close());
  for (const host of Object.keys(emitters))
    await t.test(host, async () => {
      const content = await bundleInputConsumer(
        path.join(dir, host),
        host,
        r.component,
        host === 'react' ? 'presentation-client.tsx' : 'presentation-client.ts',
        'shared/presentation-trace.ts'
      );
      const page = await browser.newPage();
      page.setDefaultTimeout(4000);
      const errors = [];
      page.on('pageerror', (e) => errors.push(e.message));
      page.on('console', (message) => {
        if (/infinite update loop|maximum recursive updates/i.test(message.text()))
          errors.push(message.text());
      });
      try {
        await page.setContent(
          '<style>section{width:160px;height:60px} [data-anchor]{height:20px}</style><main id="app"></main>'
        );
        await page.addScriptTag({ content });
        await settle(page);
        assert.deepEqual(errors, []);
        await page.evaluate(() => {
          window.exactRoot = document.querySelector('#exact section');
        });
        await geometry(page);
        await gestures(page);
        await windows(page);
        if (host === 'web-components') await elementRenderer(page);
        await presence(page, host);
        assert.deepEqual(errors, []);
      } finally {
        await page.close();
      }
    });
});
