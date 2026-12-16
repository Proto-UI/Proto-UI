import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { chromium } from 'playwright-core';
import { authoredSource } from './fixtures/authoring-source.mjs';
import { localCounter } from './fixtures/backend-programs.ts';
import { bundleInputConsumer, emitters, inputTraces } from './fixtures/input-consumer.mjs';
import { typecheckNativeModule } from './fixtures/typecheck-native.mjs';

const source = new URL('./fixtures/authoring-ownership/owner.proto.ts.txt', import.meta.url);

function observePresence(value) {
  const ir = localCounter();
  const { source } = ir;
  ir.types = [{ kind: 'presence', value, source }];
  ir.props.push({ id: 'flag', name: 'flag', type: 'data:0', source });
  ir.behaviors.push({
    binding: { id: 'watch', name: 'watch', type: 'data:0', source },
    phase: 'pure',
    params: [],
    dependencies: ['flag'],
    body: [{ kind: 'return', value: { kind: 'prop', id: 'flag' }, source }],
  });
  ir.observers = [{ watched: ['watch'], fn: 'increment', source }];
  return ir;
}

function reactPresenceTrace({ name }) {
  const { createRoot, createElement, flushSync, [name]: Component } = window.consumer;
  const root = createRoot(document.createElement('div'));
  const ref = { current: null };
  const values = name === 'numeric' ? [0, 0, 1, 1] : [undefined, undefined];
  try {
    return [{}, {}, ...values.map((flag) => ({ flag })), {}, {}].map((props) => {
      flushSync(() => root.render(createElement(Component, { ...props, ref })));
      return ref.current.count;
    });
  } finally {
    root.unmount();
  }
}

test('React observers distinguish omitted unit from present undefined and track payload changes', async (t) => {
  const ir = observePresence('unit');
  const unit = emitters.react(ir);
  const numeric = emitters.react(observePresence('number'));
  typecheckNativeModule(unit, 'react');
  typecheckNativeModule(numeric, 'react');
  const browser = await chromium.launch({ executablePath: process.env.PUI_CHROMIUM_EXECUTABLE });
  t.after(() => browser.close());
  const traces = await inputTraces(
    browser,
    'react',
    ir.name,
    { unit, numeric },
    reactPresenceTrace
  );
  assert.deepEqual(traces.unit, [0, 0, 1, 1, 2, 2]);
  assert.deepEqual(traces.numeric, [0, 0, 1, 1, 2, 2, 3, 3]);
});

function commits() {
  const { handle, events } = window.ownership;
  const publish = (value) => [handle.publish(value).status, events.splice(0)];
  const first = publish(1);
  const unchanged = publish(1);
  const equalShape = publish(2);
  const failed = handle.discard().status;
  const afterFailure = [handle.left, handle.right, events.splice(0)];
  window.ownership.onEntry = (value) => {
    if (value !== 'first') return;
    delete window.ownership.onEntry;
    events.push(handle.publish(0).status);
  };
  return { first, unchanged, equalShape, failed, afterFailure, nested: publish(3) };
}

// Both ownership variants publish the same derived Context. Only one has change observers.
function withRelay(ir) {
  const { binding } = ir.behaviors.find((fn) => fn.binding.name === 'levelShape');
  const key = { ...binding, id: 'relay', name: 'RELAY' };
  return {
    ...ir,
    keys: [...ir.keys, { binding: key, exportName: key.name, debugName: 'relay' }],
    provides: [{ key: key.id, fn: binding.id, source: binding.source }],
  };
}

async function moveDuringRelay() {
  const { events, levelParent, listen } = window.ownership;
  const busy = levelParent(1);
  const quiet = levelParent(0);
  const seen = [];
  const stop = listen((value) => {
    seen.push(value);
    if (seen.length === 2) quiet.move();
  });
  busy.move();
  const moved = events.splice(0);
  busy.publish(2);
  const stale = events.splice(0);
  quiet.publish(1);
  stop();
  const live = events.splice(0);
  const releases = [[busy.releases, quiet.releases]];
  window.ownership.dispose();
  await Promise.resolve();
  releases.push([busy.releases, quiet.releases]);
  quiet.move();
  return { seen, moved, stale, live, releases };
}

async function moveDuringRelease() {
  const { dispose, events, levelParent } = window.ownership;
  const take = () => events.splice(0);
  const latest = levelParent(0);
  const intermediate = levelParent(1);
  let reentered = false;
  const initial = levelParent(0, () => {
    if (reentered) return;
    reentered = true;
    latest.move();
  });
  initial.move();
  const initialEvents = take();
  intermediate.move();
  const moved = take();
  initial.publish(1);
  intermediate.publish(0);
  const stale = take();
  latest.publish(1);
  const live = take();
  const releases = [[initial.releases, intermediate.releases, latest.releases]];
  dispose();
  await Promise.resolve();
  releases.push([initial.releases, intermediate.releases, latest.releases]);
  return { initialEvents, moved, stale, live, releases };
}

async function moveContextReader() {
  const { levelParent, events, setLevel, dispose, handle } = window.ownership;
  const take = () => events.splice(0);
  const zero = levelParent(0);
  const busy = levelParent(1);
  const replacement = levelParent(2);
  const initial = take();
  busy.move();
  const changed = take();
  replacement.move();
  busy.publish(0);
  await setLevel(1);
  const equalAndDetached = take();
  replacement.publish(0);
  const current = take();
  window.ownership.onEntry = (value) => {
    if (value === 'busy') zero.move();
  };
  busy.publish(1);
  busy.move();
  delete window.ownership.onEntry;
  const nested = take();
  busy.publish(2);
  const stale = take();
  zero.publish(3);
  const live = take();
  dispose();
  await Promise.resolve();
  const retired = [take(), handle.activate().status];
  replacement.move();
  zero.publish(4);
  const remounted = take();
  replacement.publish(1);
  return {
    initial,
    changed,
    equalAndDetached,
    current,
    nested,
    stale,
    live,
    retired,
    remounted,
    next: take(),
  };
}

async function ownership() {
  const { handle, events, update } = window.ownership;
  const snap = () => [handle.active, events.splice(0)];
  const trace = [snap()];
  handle.activate();
  trace.push(snap());
  await update({ active: true });
  trace.push(snap());
  await update({ active: false });
  trace.push(snap());
  handle.activate();
  trace.push(snap());
  await update({ active: undefined });
  trace.push(snap());
  handle.activate();
  trace.push(snap());
  await update({ active: false });
  trace.push(snap());
  await update({});
  trace.push(snap());
  handle.activate();
  trace.push(snap());
  await update({ fixed: true, active: false });
  trace.push(snap());
  await update({ active: false });
  trace.push(snap());
  return trace;
}

async function lifetime(host) {
  const { handle, events, update, dispose, show } = window.ownership;
  const button = document.querySelector('button');
  const press = () => button.dispatchEvent(new PointerEvent('pointerdown'));
  const trace = [];
  press();
  trace.push(handle.pressed);
  await update({ active: false, disabled: true });
  trace.push(handle.pressed, events.splice(0));
  press();
  if (show) {
    await show(false);
    press();
    trace.push(handle.pressed, events.splice(0));
    await show(true);
    press();
    trace.push(handle.pressed);
  } else if (host === 'web-components') {
    const element = button.parentElement;
    element.remove();
    document.querySelector('#app').append(element);
    await Promise.resolve();
    trace.push(handle.pressed, events.splice(0));
  }
  dispose();
  await Promise.resolve();
  press();
  trace.push(events.splice(0), handle.activate().status);
  return trace;
}

test('compiled change observers, dynamic ownership, and view cleanup follow host commit boundaries', async (t) => {
  const result = authoredSource(source, 'OwnershipButton');
  assert.equal(result.status, 'produced', JSON.stringify(result.diagnostics));
  const ir = result.component;
  // Standalone IR failure terminator exercises real rollback; authored source covers the rest.
  const discard = ir.behaviors.find((fn) => fn.binding.name === 'discard');
  assert.ok(discard.body.length > 0);
  discard.body.push({ kind: 'fail', reason: 'discard', source: discard.binding.source });
  const dir = await mkdtemp(path.join(tmpdir(), 'proto-ownership-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const browser = await chromium.launch({ executablePath: process.env.PUI_CHROMIUM_EXECUTABLE });
  t.after(() => browser.close());
  for (const host of Object.keys(emitters))
    await t.test(host, async () => {
      const content = await bundleInputConsumer(
        path.join(dir, host),
        host,
        host === 'web-components' ? withRelay(ir) : ir,
        host === 'react' ? 'ownership-client.tsx' : 'ownership-client.ts',
        'shared/ownership.ts'
      );
      const page = await browser.newPage();
      try {
        const errors = [];
        const rejected = [];
        page.on('pageerror', (error) => errors.push(error.message));
        page.on('console', (msg) => {
          if (msg.type() === 'error' && msg.text().includes('same input presence'))
            rejected.push(msg.text());
        });
        await page.setContent('<main id="app"></main>');
        await page.addScriptTag({ content });
        if (host === 'web-components') {
          assert.deepEqual(await page.evaluate(moveDuringRelay), {
            seen: [true, false, true, false],
            releases: [
              [1, 0],
              [1, 1],
            ],
            moved: ['quiet'],
            stale: [],
            live: ['busy'],
          });
          await page.goto('about:blank');
          await page.setContent('<main id="app"></main>');
          await page.addScriptTag({ content });
          assert.deepEqual(await page.evaluate(moveDuringRelease), {
            initialEvents: [],
            moved: [],
            stale: [],
            live: ['busy'],
            releases: [
              [1, 0, 0],
              [1, 0, 1],
            ],
          });
          await page.goto('about:blank');
          await page.setContent('<main id="app"></main>');
          await page.addScriptTag({ content });
          assert.deepEqual(await page.evaluate(moveContextReader), {
            initial: [],
            changed: ['busy'],
            equalAndDetached: [],
            current: ['quiet'],
            nested: ['busy', 'quiet'],
            stale: [],
            live: ['busy'],
            retired: [['clean', 'after clean'], 'disposed'],
            remounted: [],
            next: ['busy'],
          });
          await page.goto('about:blank');
          await page.setContent('<main id="app"></main>');
          await page.addScriptTag({ content });
        }
        assert.deepEqual(await page.evaluate(commits), {
          first: ['committed', ['first', 'second', [1, 2], 'shape']],
          unchanged: ['committed', ['first', 'second']],
          equalShape: ['committed', ['first', 'second', [2, 3]]],
          failed: 'failed',
          afterFailure: [2, 3, []],
          nested: [
            'committed',
            ['first', 'queued', 'second', [3, 4], 'first', 'second', [0, 1], 'shape'],
          ],
        });
        assert.deepEqual(await page.evaluate(ownership), [
          [true, []],
          [true, [['request', false, true]]],
          [true, []],
          [false, ['inactive']],
          [false, [['request', true, false]]],
          [false, ['inactive']],
          [true, [['request', true, true], 'active']],
          [false, ['inactive']],
          [false, ['inactive']],
          [true, [['request', true, true], 'active']],
          [true, []],
          [false, ['inactive']],
        ]);
        assert.equal(rejected.length, 1);
        assert.deepEqual(
          await page.evaluate(async () => {
            const { events, setLevel } = window.ownership;
            const trace = [];
            for (const level of [1, 2, 0]) {
              await setLevel(level);
              trace.push(events.splice(0));
            }
            return trace;
          }),
          [['busy'], [], ['quiet']]
        );
        assert.equal(await page.locator('button').innerText(), 'Off');
        assert.deepEqual(await page.evaluate(lifetime, host), [
          true,
          false,
          ['disabled'],
          ...(host === 'web-components' ? [true, []] : [false, ['clean', 'after clean'], true]),
          ['clean', 'after clean'],
          'disposed',
        ]);
        if (host !== 'web-components') {
          await page.goto('about:blank');
          await page.setContent('<main id="app"></main>');
          await page.addScriptTag({ content });
          assert.deepEqual(
            await page.evaluate(async (host) => {
              const { show, dispose, handle, events, update } = window.ownership;
              await show(false);
              const retained = [handle.active, handle.pressed];
              if (host === 'react') {
                await update({ active: false });
                await update({});
                retained.push(handle.active);
              }
              dispose();
              return [retained, events, handle.activate().status];
            }, host),
            host === 'react'
              ? [[true, false, false], ['clean', 'after clean', 'inactive', 'inactive'], 'disposed']
              : [[true, false], ['clean', 'after clean'], 'disposed']
          );
        }
        await page.goto('about:blank');
        await page.setContent('<main id="app"></main>');
        await page.addScriptTag({ content });
        const reentrantCleanup = await page.evaluate(async () => {
          const { handle, events, dispose } = window.ownership;
          document.querySelector('button').dispatchEvent(new PointerEvent('pointerdown'));
          window.ownership.onEntry = (value) => {
            if (value === 'first') dispose();
          };
          handle.publish(1);
          await Promise.resolve();
          return [
            events.filter((value) => value === 'clean' || value === 'after clean'),
            handle.activate().status,
          ];
        });
        assert.deepEqual(reentrantCleanup, [['clean', 'after clean'], 'disposed']);
        assert.deepEqual(errors, []);
      } finally {
        await page.close();
      }
    });
});

// With no observations or authored cleanup, the native listener alone must
// acquire and retire a view. Press the old root before any successful press.
test('fixed ownership keeps pointer input confined to the current view without cleanup actions', async (t) => {
  const result = authoredSource(source, 'OwnershipButton');
  assert.equal(result.status, 'produced', JSON.stringify(result.diagnostics));
  const ir = result.component;
  delete ir.props[0].controlMode;
  delete ir.controlled[0].local;
  delete ir.observers;
  delete ir.unmounted;
  const dir = await mkdtemp(path.join(tmpdir(), 'proto-listener-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const browser = await chromium.launch({ executablePath: process.env.PUI_CHROMIUM_EXECUTABLE });
  t.after(() => browser.close());
  for (const host of Object.keys(emitters))
    await t.test(host, async (child) => {
      const content = await bundleInputConsumer(
        dir,
        host,
        host === 'web-components' ? withRelay(ir) : ir,
        host === 'react' ? 'ownership-client.tsx' : 'ownership-client.ts',
        'shared/ownership.ts'
      );
      const page = await browser.newPage();
      child.after(() => page.close());
      const errors = [];
      page.on('pageerror', (error) => errors.push(error.message));
      await page.setContent('<main id="app"></main>');
      await page.addScriptTag({ content });
      if (host === 'web-components') {
        assert.deepEqual(await page.evaluate(moveDuringRelay), {
          seen: [true, false, true, false],
          releases: [
            [1, 0],
            [1, 1],
          ],
          moved: [],
          stale: [],
          live: [],
        });
      }
      assert.deepEqual(
        await page.evaluate(async () => {
          const { handle, show, dispose, events } = window.ownership;
          const root = document.querySelector('button');
          const press = (button) => button.dispatchEvent(new PointerEvent('pointerdown'));
          const trace = [handle.pressed];
          if (show) {
            await show(false);
            press(root);
            trace.push(handle.pressed);
            await show(true);
          }
          const current = document.querySelector('button');
          press(current);
          trace.push(handle.pressed);
          dispose();
          await Promise.resolve();
          press(current);
          trace.push(handle.activate().status, events);
          return trace;
        }),
        host === 'web-components'
          ? [false, true, 'disposed', []]
          : [false, false, true, 'disposed', []]
      );
      assert.deepEqual(errors, []);
    });
});
