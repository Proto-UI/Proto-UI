import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { chromium } from 'playwright-core';
import { authoredSource } from './fixtures/authoring-source.mjs';
import { bundleInputConsumer, emitters } from './fixtures/input-consumer.mjs';

const source = new URL(
  './fixtures/authoring-native-controls/controls.proto.ts.txt',
  import.meta.url
);
const settle = (page) =>
  page.evaluate(
    () => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)))
  );
const update = async (page, patch) => {
  await page.evaluate((p) => window.controls.update(p), patch);
  await settle(page);
};
async function editing(page) {
  const input = page.locator('input:not([type=file])'),
    multi = page.locator('textarea');
  assert.equal(await input.inputValue(), 'seed');
  assert.equal(await multi.inputValue(), 'seed');
  await multi.fill('draft\nline');
  await update(page, {
    defaultValue: 'later',
    placeholder: 'new',
    fieldName: 'notes',
    maxLength: 11,
    readOnly: true,
    disabled: true,
  });
  for (const node of [input, multi])
    assert.deepEqual(
      await node.evaluate((el) => [
        el.placeholder,
        el.name,
        el.maxLength,
        el.readOnly,
        el.disabled,
      ]),
      ['new', 'notes', 11, true, true]
    );
  assert.equal(await multi.inputValue(), 'draft\nline');
  assert.equal(await multi.evaluate((el) => el.defaultValue), 'later');
  await multi.evaluate((el) => el.form.reset());
  assert.equal(await multi.inputValue(), 'later');
  await page.evaluate(() => window.controls.rename('-only-state'));
  await settle(page);
  assert.equal(await input.getAttribute('name'), 'notes-only-state');
  await update(page, { readOnly: false, disabled: false, value: 'a😀bc' });
  await page.evaluate(() => window.controls.focus());
  assert.ok(await input.evaluate((el) => el === document.activeElement));
  await input.evaluate((el) => el.setSelectionRange(1, 3, 'backward'));
  await update(page, { value: 'x😀yz' });
  assert.deepEqual(
    await input.evaluate((el) => [el.selectionStart, el.selectionEnd, el.selectionDirection]),
    [1, 3, 'backward']
  );
  await input.evaluate((el) => {
    el.dispatchEvent(new CompositionEvent('compositionstart', { data: '' }));
    el.value = '候选';
    el.setSelectionRange(1, 2, 'forward');
    el.dispatchEvent(new CompositionEvent('compositionupdate', { data: '候选' }));
    el.dispatchEvent(
      new InputEvent('input', { data: '选', inputType: 'insertCompositionText', isComposing: true })
    );
  });
  await update(page, { value: 'accepted' });
  assert.equal(await input.inputValue(), '候选');
  await input.evaluate((el) => {
    el.dispatchEvent(new CompositionEvent('compositionend', { data: '候选' }));
    el.dispatchEvent(new Event('change'));
  });
  await settle(page);
  assert.equal(await input.inputValue(), 'accepted');
  const facts = await page.evaluate(() => window.controls.edits);
  const ime = facts.find((e) => e.type === 'input' && e.composing);
  assert.deepEqual(ime, {
    type: 'input',
    value: '候选',
    data: { kind: 'some', value: '选' },
    inputType: { kind: 'some', value: 'insertCompositionText' },
    composing: true,
    selection: { kind: 'some', value: { start: 1, end: 2, direction: 'forward' } },
  });
  for (const type of [
    'compositionStart',
    'compositionUpdate',
    'compositionEnd',
    'selectionChange',
    'change',
  ])
    assert.ok(
      facts.some((e) => e.type === type),
      type
    );
  assert.deepEqual(facts.find((e) => e.type === 'change').inputType, { kind: 'none' });
  await input.evaluate((el) => {
    Object.defineProperty(el, 'selectionStart', {
      configurable: true,
      get() {
        throw new Error('no selection');
      },
    });
    el.dispatchEvent(new Event('selectionchange'));
    delete el.selectionStart;
  });
  assert.deepEqual(await page.evaluate(() => window.controls.edits.at(-1).selection), {
    kind: 'none',
  });
  await update(page, { value: undefined });
  await input.fill('local');
  await update(page, { placeholder: 'withdrawn' });
  assert.equal(await input.inputValue(), 'local');
}
async function picking(page) {
  const input = page.locator('input[type=file]');
  assert.equal(await input.getAttribute('accept'), '.txt');
  await input.setInputFiles([
    { name: 'left hand.txt', mimeType: 'text/plain', buffer: Buffer.from('123') },
    { name: '右.txt', mimeType: 'text/plain', buffer: Buffer.from('45') },
  ]);
  const first = { count: 2, names: ['left hand.txt', '右.txt'], totalBytes: 5 };
  assert.deepEqual(await page.evaluate(() => window.controls.files.at(-1)), first);
  await page.evaluate(() => window.controls.reset());
  assert.equal(await input.evaluate((el) => el.files.length), 0);
  assert.deepEqual(await page.evaluate(() => window.controls.files), [
    first,
    { count: 0, names: [], totalBytes: 0 },
  ]);
  assert.deepEqual(await page.evaluate(() => window.controls.immutable), [true, true]);
  await update(page, { multiple: false, accept: 'image/*', disabled: true });
  assert.deepEqual(await input.evaluate((el) => [el.multiple, el.accept, el.disabled]), [
    false,
    'image/*',
    true,
  ]);
  await update(page, { disabled: false });
}
async function pictures(page) {
  const img = page.locator('img');
  const statuses = () => page.evaluate(() => window.controls.statuses);
  assert.deepEqual(await statuses(), ['idle']);
  const good =
    'data:image/svg+xml,%3Csvg xmlns="http://www.w3.org/2000/svg" width="2" height="2"/%3E';
  await update(page, { uri: good, description: 'Landscape', fit: 'cover' });
  await page.waitForFunction(() => window.controls.statuses.at(-1) === 'loaded');
  assert.deepEqual(await img.evaluate((el) => [el.naturalWidth, el.alt, el.style.objectFit]), [
    2,
    'Landscape',
    'cover',
  ]);
  await update(page, {
    uri: 'data:image/png,broken',
    decorative: true,
    description: '',
    fit: 'fill',
  });
  await page.waitForFunction(() => window.controls.statuses.at(-1) === 'error');
  assert.deepEqual(await img.evaluate((el) => [el.alt, el.style.objectFit]), ['', 'fill']);
  await update(page, { uri: '' });
  assert.equal(await img.getAttribute('src'), null);
  await update(page, { uri: good, decorative: false, description: ' ' });
  assert.equal(await img.getAttribute('src'), null);
  await update(page, { uri: '', decorative: true, description: '' });
  // 可控的完成顺序覆盖换源与卸载；上面的成功和错误由 Chromium 真实解码。
  await page.evaluate(() => {
    window.decodes = [];
    HTMLImageElement.prototype.decode = function () {
      return new Promise((ok, err) => window.decodes.push({ ok, err }));
    };
  });
  await update(page, { uri: 'opaque:first' });
  await update(page, { uri: 'opaque:second' });
  const before = await statuses();
  assert.deepEqual(before.slice(-2), ['loading', 'loading']);
  await page.evaluate(() => {
    window.decodes[1].ok();
    window.decodes[0].err();
  });
  assert.deepEqual(await statuses(), [...before, 'loaded']);
  await update(page, { uri: 'opaque:pending' });
}
async function timers(page) {
  await page.clock.install();
  const call = (name, ms) =>
    page.evaluate(
      ([name, ms]) => window.controls.timer()[name](...(ms === undefined ? [] : [ms])),
      [name, ms]
    );
  const state = () =>
    page.evaluate(() => {
      const { remaining, status, fired } = window.controls.timer();
      return { remaining, status, fired };
    });
  await call('start', 2000);
  await page.clock.runFor(500);
  await call('pause');
  const paused = await state();
  assert.equal(paused.status, 'paused');
  assert.ok(paused.remaining > 1400 && paused.remaining <= 1500, JSON.stringify(paused));
  await page.clock.runFor(5000);
  assert.deepEqual(await state(), paused);
  await call('resume');
  await page.clock.runFor(Math.floor(paused.remaining) - 30);
  assert.equal((await state()).status, 'waiting');
  await page.clock.runFor(60);
  assert.equal((await state()).status, 'finished');
  assert.ok((await state()).fired > 0);
  await call('start', -1);
  await page.waitForFunction(() => window.controls.timer().status === 'invalid-duration');
  await call('start', 100);
  await call('start', 500);
  await page.clock.runFor(200);
  assert.equal((await state()).status, 'waiting');
  await call('stop');
  await page.clock.runFor(1000);
  assert.equal((await state()).status, 'stopped');
  const ticks = await page.evaluate(() => window.controls.ticks.slice());
  assert.equal(ticks.length, 1);
  await call('start', 200);
  const statusBefore = await page.evaluate(() => window.controls.statuses.slice());
  await page.evaluate(() => {
    window.controls.dispose();
    window.decodes.at(-1).ok();
  });
  await page.clock.runFor(1000);
  assert.deepEqual(await page.evaluate(() => window.controls.statuses), statusBefore);
  assert.deepEqual(await page.evaluate(() => window.controls.ticks), ticks);
}
test('原生编辑、图片、文件选择和拥有者计时器通过五个 Chromium 消费者', async (t) => {
  const r = authoredSource(source, 'Controls');
  assert.equal(r.status, 'produced', JSON.stringify(r.diagnostics));
  const dir = await mkdtemp(path.join(tmpdir(), 'proto-native-controls-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const browser = await chromium.launch({ executablePath: process.env.PUI_CHROMIUM_EXECUTABLE });
  t.after(() => browser.close());
  for (const target of [...Object.keys(emitters), 'react-reference'])
    await t.test(target, async () => {
      const reference = target === 'react-reference',
        host = reference ? 'react' : target;
      const content = await bundleInputConsumer(
        path.join(dir, target),
        host,
        r.component,
        host === 'react' ? 'native-controls-client.tsx' : 'native-controls-client.ts',
        'shared/native-controls.ts',
        { reference }
      );
      const page = await browser.newPage();
      page.setDefaultTimeout(5000);
      const errors = [];
      page.on('pageerror', (e) => errors.push(e.message));
      try {
        await page.setContent('<form><main id="app"></main></form>');
        if (host === 'web-components') {
          await page.evaluate(() => {
            window.nativeEdits = [];
            for (const type of [
              'input',
              'change',
              'compositionstart',
              'compositionupdate',
              'compositionend',
            ]) {
              document
                .querySelector('form')
                .addEventListener(type, () => window.nativeEdits.push(type));
            }
          });
        }
        await page.addScriptTag({ content });
        await settle(page);
        assert.deepEqual(errors, []);
        await editing(page);
        await picking(page);
        if (host === 'web-components')
          assert.deepEqual(await page.evaluate(() => window.nativeEdits), []);
        await pictures(page);
        await timers(page);
        assert.deepEqual(errors, []);
      } finally {
        await page.close();
      }
    });
});
