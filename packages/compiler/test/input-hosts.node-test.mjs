import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { chromium } from 'playwright-core';
import { validateComponent } from '@proto.ui/compiler/targets/validate';
import { authoredSource } from './fixtures/authoring-source.mjs';
import { bundleInputConsumer, emitters } from './fixtures/input-consumer.mjs';

const fixture = new URL('./fixtures/authoring-input/input.proto.ts.txt', import.meta.url);

function deadlines() {
  const { handle, hooks, entries } = window.input;
  function space(cancelable = true) {
    const sample = new KeyboardEvent('keydown', { key: ' ', code: 'Space', cancelable });
    return [window.dispatchEvent(sample), sample.defaultPrevented];
  }
  const standalone = [space(), entries.splice(0)];
  handle.disable();
  const disabled = [space(), entries.splice(0)];
  handle.enable();
  const passive = [space(false), entries.splice(0)];
  function nested(action) {
    handle.enable();
    // The first dispatch interrupts payload preparation, the second interrupts delivery.
    hooks.read = () => entries.push(['read', handle.eligible, ...space()]);
    hooks.entry = (value) => {
      if (value === 'outer') entries.push(['delivery', handle.eligible, ...space()]);
    };
    handle[action]();
    delete hooks.read;
    delete hooks.entry;
    return entries.splice(0);
  }
  return { standalone, disabled, passive, sample: nested('sample'), once: nested('sampleOnce') };
}

function publication() {
  const { handle, watch, entries } = window.input;
  handle.enable();
  if (!watch) return;
  const stop = watch(() => {
    const allowed = window.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'Pair', cancelable: true })
    );
    entries.push(['published', handle.eligible, allowed]);
  });
  handle.disable();
  stop();
  return entries.splice(0);
}

function payloads() {
  const { handle, keys, entries, points } = window.input;
  const button = document.querySelector('button');
  handle.disable();
  keys.length = points.length = entries.length = 0;
  const mods = {
    key: 'F9',
    code: 'F9',
    repeat: true,
    altKey: true,
    ctrlKey: false,
    metaKey: true,
    shiftKey: false,
  };
  window.dispatchEvent(new KeyboardEvent('keydown', mods));
  button.dispatchEvent(
    new KeyboardEvent('keyup', {
      ...mods,
      bubbles: true,
      repeat: false,
      altKey: false,
      ctrlKey: true,
      metaKey: false,
      shiftKey: true,
    })
  );
  const keyEntries = entries.splice(0);
  // Reading the native sample can itself run host code. The predicate uses entry state.
  handle.enable();
  const sample = new KeyboardEvent('keydown', { cancelable: true });
  Object.defineProperty(sample, 'key', {
    get() {
      handle.disable();
      return ' ';
    },
  });
  const snapshot = [window.dispatchEvent(sample), entries.splice(0)];
  function point(target, type, kind, buttons, broken) {
    const event = new PointerEvent(type, { pointerId: 7, pointerType: kind, buttons, button: 1 });
    if (broken)
      Object.defineProperty(event, broken, {
        get() {
          throw Error(broken);
        },
      });
    target.dispatchEvent(event);
  }
  point(button, 'pointerdown', 'mouse', 1);
  point(button, 'pointermove', 'touch', 0);
  point(button, 'pointerup', 'pen', 0, 'buttons');
  point(button, 'pointercancel', 'mouse', 4, 'pointerType');
  point(button, 'pointerenter', 'MOUSE', 1);
  point(button, 'pointerleave', '', 0);
  point(document.body, 'pointerenter', 'pen', 0);
  return { keys: keys.slice(0, 2), keyEntries, snapshot, points };
}

function canceledPresses() {
  const { entries } = window.input;
  entries.length = 0;
  const button = document.querySelector('button');
  const phases = () =>
    entries.splice(0).filter((name) => ['start', 'end', 'cancel', 'commit'].includes(name));
  function pointer(type, id, target = button) {
    target.dispatchEvent(
      new PointerEvent(type, { pointerId: id, pointerType: 'pen', isPrimary: true, bubbles: true })
    );
  }
  pointer('pointerdown', 4);
  pointer('pointerup', 5);
  pointer('pointercancel', 4);
  pointer('pointerup', 4);
  const canceled = phases();
  pointer('pointerdown', 4);
  pointer('pointerup', 4, document.body);
  const outside = phases();
  pointer('pointerdown', 4);
  window.dispatchEvent(new Event('blur'));
  pointer('pointerup', 4);
  const blur = phases();
  const key = (type, value, repeat = false) =>
    button.dispatchEvent(new KeyboardEvent(type, { key: value, repeat, bubbles: true }));
  key('keydown', ' ');
  key('keydown', ' ', true);
  key('keydown', 'Escape');
  key('keyup', ' ');
  const escape = phases();
  key('keydown', ' ');
  button.dispatchEvent(new FocusEvent('focusout', { relatedTarget: document.body }));
  key('keyup', ' ');
  const focusout = phases();
  key('keydown', ' ');
  window.dispatchEvent(new Event('blur'));
  key('keyup', ' ');
  const spaceBlur = phases();
  key('keydown', 'Enter');
  button.dispatchEvent(new FocusEvent('focusout', { relatedTarget: document.body }));
  window.dispatchEvent(new Event('blur'));
  key('keyup', 'Enter');
  const enterAfterCommit = phases();
  return { canceled, outside, blur, escape, focusout, spaceBlur, enterAfterCommit };
}

function keyboardPressTimelines() {
  const { entries } = window.input;
  const button = document.querySelector('button');
  const phases = () =>
    entries.splice(0).filter((name) => ['start', 'end', 'commit', 'cancel'].includes(name));
  const key = (type, value, repeat = false) =>
    button.dispatchEvent(
      new KeyboardEvent(type, { key: value, repeat, bubbles: true, cancelable: true })
    );
  phases();

  key('keydown', 'Enter');
  const enterKeydownOnly = phases();
  key('keyup', 'Enter');
  const enterKeyupAfterCommit = phases();

  key('keydown', 'Enter');
  key('keydown', 'Enter', true);
  key('keydown', 'Enter', true);
  const enterRepeatsBeforeKeyup = phases();
  key('keyup', 'Enter');
  const enterRepeatsAfterKeyup = phases();

  key('keydown', ' ');
  const spaceKeydownOnly = phases();
  key('keydown', ' ', true);
  key('keydown', ' ', true);
  const spaceRepeats = phases();
  key('keyup', ' ');
  const spaceKeyup = phases();
  key('keyup', ' ');
  const spaceSecondKeyup = phases();

  key('keydown', ' ');
  const overlapSpaceKeydown = phases();
  key('keydown', 'Enter');
  const enterWhileSpaceArmed = phases();
  key('keyup', 'Enter');
  const overlapEnterKeyup = phases();
  key('keyup', ' ');
  const spaceAfterEnterOverlap = phases();

  return {
    enterKeydownOnly,
    enterKeyupAfterCommit,
    enterRepeatsBeforeKeyup,
    enterRepeatsAfterKeyup,
    spaceKeydownOnly,
    spaceRepeats,
    spaceKeyup,
    spaceSecondKeyup,
    overlapSpaceKeydown,
    enterWhileSpaceArmed,
    overlapEnterKeyup,
    spaceAfterEnterOverlap,
  };
}

function retireDuringDispatch() {
  const { handle, entries, keys, points, hooks, dispose } = window.input;
  handle.enable();
  keys.length = entries.length = points.length = 0;
  const button = document.querySelector('button');
  hooks.entry = (value) => {
    if (value === 'root-down') dispose();
  };
  const beforeGlobal = button.dispatchEvent(
    new KeyboardEvent('keydown', { key: ' ', bubbles: true, cancelable: true })
  );
  const after = window.dispatchEvent(new KeyboardEvent('keydown', { key: ' ', cancelable: true }));
  window.dispatchEvent(new KeyboardEvent('keyup', { key: ' ' }));
  document.body.dispatchEvent(new PointerEvent('pointerenter'));
  button.dispatchEvent(new PointerEvent('pointermove'));
  return { beforeGlobal, after, entries, keys, points };
}

test('compiled Web inputs honor native deadlines, committed state and view lifetime', async (t) => {
  const result = authoredSource(fixture, 'InputOwner');
  assert.equal(result.status, 'produced', JSON.stringify(result.diagnostics));
  const directory = await mkdtemp(path.join(tmpdir(), 'proto-input-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const browser = await chromium.launch({ executablePath: process.env.PUI_CHROMIUM_EXECUTABLE });
  t.after(() => browser.close());
  for (const host of Object.keys(emitters))
    await t.test(host, async () => {
      const content = await bundleInputConsumer(
        directory,
        host,
        result.component,
        host === 'react' ? 'input.tsx' : 'input.ts',
        'shared/input-trace.ts'
      );
      const page = await browser.newPage();
      try {
        const errors = [];
        page.on('pageerror', (error) => errors.push(error.message));
        await page.setContent('<main id="app"></main>');
        const cdp = await page.context().newCDPSession(page);
        const nativeListeners = async () =>
          (
            await cdp.send('Runtime.evaluate', {
              expression:
                "['keydown', 'keyup', 'pointerenter'].map(type => getEventListeners(window)[type]?.length ?? 0)",
              includeCommandLineAPI: true,
              returnByValue: true,
            })
          ).result.value;
        const before = await nativeListeners();
        await page.addScriptTag({ content });
        assert.deepEqual(
          await nativeListeners(),
          before.map((count) => count + 1)
        );
        // A real focused button outside the owner normally clicks on Space keyup.
        const native = page.locator('#native');
        await page.evaluate(() => {
          const button = document.createElement('button');
          button.id = 'native';
          button.dataset.clicks = '0';
          button.onclick = () => {
            button.dataset.clicks = String(Number(button.dataset.clicks) + 1);
          };
          document.body.append(button);
        });
        await native.press('Space');
        assert.equal(await native.getAttribute('data-clicks'), '0');
        await page.evaluate(() => window.input.handle.disable());
        await native.press('Space');
        assert.equal(await native.getAttribute('data-clicks'), '1');
        await native.evaluate((el) => el.remove());
        await page.evaluate(() => {
          window.input.handle.enable();
          window.input.entries.length = 0;
        });
        const read = ['read', true, false, true];
        const delivered = ['delivery', false, true, false];
        assert.deepEqual(await page.evaluate(deadlines), {
          standalone: [[false, true], ['key-enabled']],
          disabled: [[true, false], ['key-disabled']],
          passive: [[true, false], ['key-enabled']],
          sample: [read, 'outer', delivered, 'tail', 'key-disabled', 'key-disabled'],
          once: [read, 'outer', delivered, 'key-disabled', 'key-disabled'],
        });
        assert.deepEqual(
          await page.evaluate(publication),
          host === 'react' ? undefined : [['published', false, true], 'key-disabled']
        );
        const point = (pointerType, pointerButtons) => ({ pointerType, pointerButtons });
        assert.deepEqual(await page.evaluate(payloads), {
          keys: [
            {
              key: 'F9',
              code: 'F9',
              repeat: true,
              altKey: true,
              ctrlKey: false,
              metaKey: true,
              shiftKey: false,
            },
            {
              key: 'F9',
              code: 'F9',
              repeat: false,
              altKey: false,
              ctrlKey: true,
              metaKey: false,
              shiftKey: true,
            },
          ],
          keyEntries: ['key-disabled', 'root-up'],
          snapshot: [false, ['key-disabled']],
          points: [
            point('mouse', 'active'),
            point('touch', 'none'),
            point('pen', 'unknown'),
            point('unknown', 'active'),
            point('unknown', 'active'),
            point('unknown', 'active'),
            point('unknown', 'none'),
            point('pen', 'none'),
          ],
        });
        const cancel = ['start', 'end', 'cancel'];
        assert.deepEqual(await page.evaluate(canceledPresses), {
          canceled: cancel,
          outside: cancel,
          blur: cancel,
          escape: cancel,
          focusout: cancel,
          spaceBlur: cancel,
          enterAfterCommit: ['start', 'end', 'commit'],
        });
        const button = page.locator('button');
        const phases = () =>
          page.evaluate(() =>
            window.input.entries
              .splice(0)
              .filter((x) => ['start', 'end', 'commit', 'cancel'].includes(x))
          );
        for (const input of [
          () => button.click(),
          () => button.press('Enter'),
          () => button.press('Space'),
        ]) {
          await input();
          assert.deepEqual(await phases(), ['start', 'end', 'commit']);
        }
        await button.focus();
        await page.keyboard.down('Space');
        await page.keyboard.press('Escape');
        await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(resolve)));
        await page.keyboard.up('Space');
        assert.deepEqual(await phases(), ['start', 'end', 'cancel']);
        await button.evaluate((el) => el.click());
        assert.deepEqual(await phases(), ['commit']);
        assert.deepEqual(await page.evaluate(keyboardPressTimelines), {
          enterKeydownOnly: ['start', 'end', 'commit'],
          enterKeyupAfterCommit: [],
          enterRepeatsBeforeKeyup: [
            'start',
            'end',
            'commit',
            'start',
            'end',
            'commit',
            'start',
            'end',
            'commit',
          ],
          enterRepeatsAfterKeyup: [],
          spaceKeydownOnly: ['start'],
          spaceRepeats: [],
          spaceKeyup: ['end', 'commit'],
          spaceSecondKeyup: [],
          overlapSpaceKeydown: ['start'],
          enterWhileSpaceArmed: ['start', 'end', 'commit'],
          overlapEnterKeyup: [],
          spaceAfterEnterOverlap: ['end', 'commit'],
        });
        // Trusted key holds also prove keyboard-synthesized clicks do not double-commit.
        await button.focus();
        await page.keyboard.down('Enter');
        await page.keyboard.down('Enter');
        const trustedEnterDown = await phases();
        await page.keyboard.up('Enter');
        assert.deepEqual(trustedEnterDown, ['start', 'end', 'commit', 'start', 'end', 'commit']);
        assert.deepEqual(await phases(), []);
        await page.keyboard.down('Space');
        await page.keyboard.down('Space');
        const trustedSpaceDown = await phases();
        await page.keyboard.up('Space');
        assert.deepEqual(trustedSpaceDown, ['start']);
        assert.deepEqual(await phases(), ['end', 'commit']);
        assert.deepEqual(await page.evaluate(retireDuringDispatch), {
          beforeGlobal: true,
          after: true,
          entries: ['root-down'],
          keys: [],
          points: [],
        });
        assert.deepEqual(await nativeListeners(), before);
        assert.deepEqual(errors, []);
      } finally {
        await page.close();
      }
    });
});

test('a nested response reads entry state while its action sees the reentrant update', async (t) => {
  const result = authoredSource(fixture, 'InputOwner');
  assert.equal(result.status, 'produced', JSON.stringify(result.diagnostics));
  const ir = structuredClone(result.component);
  const connection = ir.connections.find((c) => c.event === 'key.down' && c.scope === 'global');
  const predicate = ir.behaviors.find((fn) => fn.binding.id === connection.response.when);
  const nested = 'nestedResponse';
  const param = { ...predicate.params[0], id: 'nestedFacts' };
  ir.behaviors.push({
    ...predicate,
    binding: { ...predicate.binding, id: nested, name: nested },
    params: [param],
    body: [
      {
        kind: 'return',
        source: predicate.binding.source,
        value: { kind: 'call', fn: predicate.binding.id, args: [{ kind: 'ref', id: param.id }] },
      },
    ],
  });
  connection.response.when = nested;
  assert.deepEqual(validateComponent(ir), []);
  const directory = await mkdtemp(path.join(tmpdir(), 'proto-nested-input-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const browser = await chromium.launch({ executablePath: process.env.PUI_CHROMIUM_EXECUTABLE });
  t.after(() => browser.close());
  for (const host of Object.keys(emitters))
    await t.test(host, async () => {
      const content = await bundleInputConsumer(
        directory,
        host,
        ir,
        host === 'react' ? 'input.tsx' : 'input.ts',
        'shared/input-trace.ts'
      );
      const page = await browser.newPage();
      const errors = [];
      page.on('pageerror', (error) => errors.push(error.message));
      try {
        await page.setContent('<main id="app"></main>');
        await page.addScriptTag({ content });
        assert.deepEqual(
          await page.evaluate(() => {
            const { handle, entries } = window.input;
            handle.enable();
            entries.length = 0;
            const trace = [];
            class Sample extends KeyboardEvent {
              get key() {
                handle.disable();
                trace.push(['key', handle.eligible]);
                return ' ';
              }
              preventDefault() {
                trace.push(['preventDefault', handle.eligible]);
                super.preventDefault();
              }
            }
            const event = new Sample('keydown', { cancelable: true });
            return [window.dispatchEvent(event), event.defaultPrevented, trace, entries];
          }),
          [
            false,
            true,
            [
              ['key', false],
              ['preventDefault', false],
            ],
            ['key-disabled'],
          ]
        );
        assert.deepEqual(errors, []);
      } finally {
        await page.close();
      }
    });
});
