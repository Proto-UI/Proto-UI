import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { chromium } from 'playwright-core';
import { typecheckNativeModule } from './fixtures/typecheck-native.mjs';
import { flutterGlobalPointerProbe } from './fixtures/flutter-segment-programs.ts';
import {
  bundleInputConsumer,
  emitters,
  inputTraces,
  nativeInputTargets,
} from './fixtures/input-consumer.mjs';
import { DisposedInstanceError, observeNativeActions } from '@proto.ui/compiler/support/actions';
import { bindPress } from '../src/support/elements.ts';
import { authoredSource } from './fixtures/authoring-source.mjs';
import { validateComponent } from '@proto.ui/compiler/targets/validate';
import { analyzeComponent } from '@proto.ui/compiler/middle';

const fixture = new URL('./fixtures/authoring-pointer/pressable.proto.ts.txt', import.meta.url);
const hosts = Object.keys(emitters);

// One trace of trusted mouse input, replayed on every host. Each step names the
// connections it should start, then the projections and label that follow.
const outside = { x: 640, y: 600 };
const resting = {
  hovered: false,
  pressed: false,
  moves: 0,
  leaves: 0,
  commits: 0,
  text: 'resting',
};
const trace = [
  ['rest outside: nothing', ({ mouse }) => mouse.move(outside.x, outside.y), resting],
  [
    'onto the centre: pointer.enter, pointer.move',
    ({ mouse }, centre) => mouse.move(centre.x, centre.y),
    { ...resting, hovered: true, moves: 1, text: 'hovered' },
  ],
  [
    'down: pointer.down',
    ({ mouse }) => mouse.down(),
    { ...resting, hovered: true, pressed: true, moves: 1, text: 'pressed' },
  ],
  [
    'up: pointer.up, press.commit',
    ({ mouse }) => mouse.up(),
    { ...resting, hovered: true, moves: 1, commits: 1, text: 'hovered' },
  ],
  [
    'far outside: pointer.leave runs leave, then countLeave',
    ({ mouse }) => mouse.move(outside.x, outside.y),
    { ...resting, moves: 1, leaves: 1, commits: 1 },
  ],
];

test('compiled pointer connections follow one trusted mouse trace alike on React, Vue 3, Vue 2 and Web Components', async (t) => {
  const result = authoredSource(fixture, 'Pressable');
  assert.equal(result.status, 'produced', JSON.stringify(result.diagnostics));
  // Every registration is its own connection, both pointer.leave ones included.
  assert.deepEqual(
    result.component.connections.map(({ event }) => event),
    [
      'pointer.enter',
      'pointer.leave',
      'pointer.leave',
      'pointer.down',
      'pointer.up',
      'pointer.move',
      'pointer.cancel',
      'press.commit',
    ]
  );
  const directory = await mkdtemp(path.join(tmpdir(), 'proto-pointer-connections-'));
  t.after(() => rm(directory, { force: true, recursive: true }));
  const browser = await chromium.launch({ executablePath: process.env.PUI_CHROMIUM_EXECUTABLE });
  t.after(() => browser.close());

  const observed = {};
  const errors = {};
  for (const host of hosts) {
    const bundle = await bundleInputConsumer(
      directory,
      host,
      result.component,
      host === 'react' ? 'pointer.tsx' : 'pointer.ts'
    );

    const page = await browser.newPage();
    errors[host] = [];
    page.on('pageerror', (error) => errors[host].push(error.message));
    page.on('console', (message) => {
      if (message.type() === 'warning' || message.type() === 'error')
        errors[host].push(message.text());
    });
    await page.setContent('<main id="app"></main>');
    await page.addScriptTag({ content: bundle });
    const button = page.locator('#app button');
    await button.waitFor();
    const box = await button.boundingBox();
    const centre = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
    observed[host] = [];
    for (const [step, input] of trace) {
      await input(page, centre);
      // Every host has rendered by the second frame after the input: React renders
      // a continuous event (move, enter, leave) in a scheduler task, Vue and the
      // element patch in a microtask.
      await page.evaluate(
        () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)))
      );
      observed[host].push([step, await page.evaluate(() => window.pointerTrace.snapshot())]);
    }
    await page.close();
  }

  // The trace is stated once, so hosts that agree on a wrong answer still fail.
  const expected = trace.map(([step, , snapshot]) => [step, snapshot]);
  assert.deepEqual(observed, Object.fromEntries(hosts.map((host) => [host, expected])));
  assert.deepEqual(errors, Object.fromEntries(hosts.map((host) => [host, []])));
});

async function traceGlobalPointers({ target, name }) {
  const sdk = window.consumer;
  const Component = sdk[name];
  const host = document.body.appendChild(document.createElement('main'));
  const steps = [],
    seen = [];
  let handle, dispose;
  const styleProjection = ({ count }) => ({ zIndex: String(count) });
  const onSeen = (value) => seen.push([value, handle.count]);
  if (target === 'react') {
    const root = sdk.createRoot(host),
      ref = { current: null };
    sdk.flushSync(() =>
      root.render(sdk.createElement(Component, { ref, styleProjection, onSeen }))
    );
    handle = ref.current;
    dispose = () => root.unmount();
  } else if (target === 'vue2') {
    const vm = new sdk.Vue({
      render: (h) =>
        h(Component, { ref: 'probe', props: { styleProjection }, on: { seen: onSeen } }),
    }).$mount();
    host.append(vm.$el);
    handle = vm.$refs.probe.handle;
    dispose = () => vm.$destroy();
  } else {
    const app = sdk.createApp(Component, { styleProjection, onSeen });
    handle = app.mount(host);
    dispose = () => app.unmount();
  }

  const inputs = [
    ['pointerdown', 'mouse', 1],
    ['pointermove', 'pen', 4],
    ['click', 'mouse', 0],
    ['pointerup', 'touch', 0],
    ['pointercancel', 'unsupported', 0],
  ];
  const record = () =>
    steps.push([handle.count, host.firstElementChild.style.zIndex, seen.splice(0)]);
  record();
  for (const [type, pointerType, buttons] of inputs) {
    const send = () =>
      type === 'click'
        ? host.firstElementChild.click()
        : window.dispatchEvent(new PointerEvent(type, { pointerType, buttons }));
    if (target === 'react') sdk.flushSync(send);
    else {
      send();
      await (sdk.Vue ?? sdk).nextTick();
    }
    record();
  }
  dispose();
  // A leaked listener can still sample the event even if the action refuses to run.
  let reads = 0;
  class RetiredSample extends PointerEvent {
    get pointerType() {
      reads++;
      return super.pointerType;
    }
    get buttons() {
      reads++;
      return super.buttons;
    }
  }
  for (const [type, pointerType, buttons] of inputs)
    window.dispatchEvent(new RetiredSample(type, { pointerType, buttons }));
  host.remove();
  return { steps, retired: { reads, seen } };
}

test('global pointer connections publish normalized samples and retire with the Web view', async (t) => {
  const ir = flutterGlobalPointerProbe();
  const expected = {
    steps: [
      [0, '0', []],
      [1, '1', [['pointer.down:mouse:active', 1]]],
      [2, '2', [['pointer.move:pen:active', 2]]],
      [2, '2', []],
      [3, '3', [['pointer.up:touch:none', 3]]],
      [4, '4', [['pointer.cancel:unknown:none', 4]]],
    ],
    retired: { reads: 0, seen: [] },
  };
  const browser = await chromium.launch({ executablePath: process.env.PUI_CHROMIUM_EXECUTABLE });
  t.after(() => browser.close());
  for (const target of nativeInputTargets)
    await t.test(target, async () => {
      const original = emitters[target](ir);
      // Keep the listener, sampling and epoch check. Drop only the generated move dispatch.
      const dropped = original.replace(
        /(\baddEventListener\s*\(\s*["']pointermove["'][^{]*\{[^{}]*?)\bobserveNativeAction\w*\s*\([^;{}]*\);/,
        '$1'
      );
      assert.notEqual(dropped, original, 'expected a global pointermove dispatch');
      typecheckNativeModule(original, target);
      const traces = await inputTraces(
        browser,
        target,
        ir.name,
        { original, dropped },
        traceGlobalPointers
      );
      assert.deepEqual(traces.original, expected);
      const mutant = traces.dropped;
      assert.deepEqual(mutant.steps[2], [1, '1', []]);
    });
});

test('a target refuses the connections it cannot deliver as the Adapter does', () => {
  // A composed child's press would also reach a native pointerdown listener on the parent's root.
  const panel = authoredSource(
    new URL('./fixtures/authoring-pointer/panel.proto.ts.txt', import.meta.url),
    'Panel'
  );
  assert.equal(panel.status, 'produced', JSON.stringify(panel.diagnostics));
  for (const [host, emit] of Object.entries(emitters)) {
    for (const run of [() => analyzeComponent(panel.component, host), () => emit(panel.component)])
      assert.throws(
        run,
        (error) =>
          error.code === 'host-lowering' &&
          /pointer\.down on a root that composes a child component/.test(error.message)
      );
  }
  // The same input is admitted by the isolated-press host, not the trigger-route hosts.
  const press = {
    ...panel.component,
    connections: panel.component.connections.map((connection) => ({
      ...connection,
      event: 'press.commit',
    })),
  };
  for (const [host, emit] of Object.entries(emitters)) {
    if (host === 'web-components') {
      assert.doesNotThrow(() => analyzeComponent(press, host));
      assert.doesNotThrow(() => emit(press));
    } else {
      for (const run of [() => analyzeComponent(press, host), () => emit(press)])
        assert.throws(
          run,
          (error) =>
            error.code === 'host-lowering' &&
            /press\.commit on a root that composes a child component/.test(error.message)
        );
    }
  }
  // Absence is the only spelling of no connections, so a receiver that reads none never sees the member.
  const pressable = authoredSource(fixture, 'Pressable').component;
  assert.throws(
    () => validateComponent({ ...pressable, connections: [] }),
    (error) => error.code === 'ir-shape' && /Omit connections/.test(error.message)
  );
  // Mid-event retirement stops later registrations quietly; an already-released view still throws.
  assert.doesNotThrow(() => observeNativeActions({ status: 'committed' }, { status: 'disposed' }));
  assert.throws(
    () => observeNativeActions({ status: 'disposed' }, { status: 'committed' }),
    (error) => error instanceof DisposedInstanceError
  );
});

// Vue lets go of a view while its button stays under the pointer: KeepAlive
// deactivates it, or a leave transition outlives its released instance. Like a
// click, pointer input on that button then changes nothing and reports nothing.
const kept = {
  hovered: false,
  pressed: false,
  moves: 0,
  leaves: 0,
  commits: 0,
  leftThrows: 0,
  text: 'resting',
  connected: true,
};
const released = { text: 'resting', connected: true };
const afterLeave = { kept: { ...kept, moves: 1, leaves: 1, leftThrows: 1 }, released };
async function pointAt(page, view) {
  const box = await page.locator(`#${view} button`).boundingBox();
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
}
const pressAcross = (view) => async (page) => {
  await pointAt(page, view);
  await page.mouse.down();
  await page.mouse.up();
  await page.mouse.move(outside.x, outside.y);
};
// A step marked 'reported' expects the listener's failure on the host's error path,
// which each Vue words its own way. Every other step reports nothing.
const lifetime = [
  ['rest outside: nothing', ({ mouse }) => mouse.move(outside.x, outside.y), { kept, released }],
  [
    'onto the kept view: pointer.enter, pointer.move',
    (page) => pointAt(page, 'kept'),
    { kept: { ...kept, hovered: true, moves: 1, text: 'hovered' }, released },
  ],
  [
    'off it: pointer.leave runs leave, whose left listener throws, then still countLeave',
    ({ mouse }) => mouse.move(outside.x, outside.y),
    afterLeave,
    'reported',
  ],
  [
    'KeepAlive deactivates the kept view; its leave holds the button',
    (page) => page.evaluate(() => window.pointerLifetime.hideKept()),
    afterLeave,
  ],
  ['press across the deactivated button: nothing', pressAcross('kept'), afterLeave],
  [
    'the other view is released; its leave holds the button',
    (page) => page.evaluate(() => window.pointerLifetime.release()),
    afterLeave,
  ],
  ['press across the released button: nothing', pressAcross('released'), afterLeave],
];

test('Vue 3 and Vue 2 run every pointer registration, and none on a deactivated or released view', async (t) => {
  const result = authoredSource(fixture, 'Pressable');
  assert.equal(result.status, 'produced', JSON.stringify(result.diagnostics));
  const directory = await mkdtemp(path.join(tmpdir(), 'proto-pointer-lifetime-'));
  t.after(() => rm(directory, { force: true, recursive: true }));
  const browser = await chromium.launch({ executablePath: process.env.PUI_CHROMIUM_EXECUTABLE });
  t.after(() => browser.close());

  const observed = {};
  for (const host of ['vue3', 'vue2']) {
    const bundle = await bundleInputConsumer(
      directory,
      host,
      result.component,
      'pointer-lifetime.ts'
    );

    const page = await browser.newPage();
    const errors = [];
    page.on('pageerror', (error) => errors.push(String(error)));
    page.on('console', (message) => {
      if (message.type() === 'warning' || message.type() === 'error') errors.push(message.text());
    });
    await page.setContent('<main id="app"></main>');
    await page.addScriptTag({ content: bundle });
    await page.locator('#released button').waitFor();
    observed[host] = [];
    for (const [step, input, , reported] of lifetime) {
      const before = errors.length;
      await input(page);
      await page.evaluate(
        () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)))
      );
      const during = errors.slice(before);
      const snapshot = await page.evaluate(() => window.pointerLifetime.snapshot());
      observed[host].push([step, snapshot, reported && during.length ? reported : during]);
    }
    await page.close();
  }

  const expected = lifetime.map(([step, , snapshot, reported]) => [step, snapshot, reported ?? []]);
  assert.deepEqual(observed, { vue3: expected, vue2: expected });
});

const makePressTarget = () => {
  const listeners = new Map();
  return {
    listeners,
    addEventListener(type, fn, options) {
      const entry = { fn };
      const list = listeners.get(type) ?? [];
      list.push(entry);
      listeners.set(type, list);
      const signal = options && typeof options === 'object' ? options.signal : undefined;
      signal?.addEventListener(
        'abort',
        () => {
          const current = listeners.get(type);
          const index = current?.indexOf(entry) ?? -1;
          if (index >= 0) current.splice(index, 1);
        },
        { once: true }
      );
    },
  };
};

const emitPress = (target, type, event) => {
  for (const { fn } of [...(target.listeners.get(type) ?? [])]) fn(event);
};

const makeRealm = () => {
  const view = makePressTarget();
  return { defaultView: view, view };
};

const pointerEvent = (pointerId, path) => ({
  pointerId,
  button: 0,
  isPrimary: true,
  isTrusted: false,
  composedPath: () => path,
});

test('bindPress resolves blur and outside release listeners from the current ownerDocument realm', () => {
  const first = makeRealm();
  const second = makeRealm();
  const trace = [];
  const listeners = (name) => [() => trace.push(name)];
  const element = makePressTarget();
  element.ownerDocument = first;
  const signal = new AbortController();
  bindPress(element, signal.signal, {
    start: listeners('start'),
    end: listeners('end'),
    cancel: listeners('cancel'),
    commit: listeners('commit'),
  });

  // A same-view adoption moves the ownerDocument without re-running bind().
  element.ownerDocument = second;
  emitPress(element, 'pointerdown', pointerEvent(7, [element]));
  emitPress(first.view, 'pointerup', pointerEvent(7, [first.view]));
  assert.deepEqual(trace, ['start']);
  emitPress(second.view, 'pointerup', pointerEvent(7, [second.view]));
  assert.deepEqual(trace, ['start', 'end', 'cancel']);
  emitPress(second.view, 'pointerup', pointerEvent(7, [second.view]));
  assert.deepEqual(trace, ['start', 'end', 'cancel'], 'gesture listeners retire with the press');

  trace.length = 0;
  emitPress(element, 'keydown', { key: ' ', repeat: false, isTrusted: false });
  assert.deepEqual(trace, ['start']);
  emitPress(element, 'keydown', { key: ' ', repeat: true, isTrusted: false });
  assert.deepEqual(trace, ['start'], 'repeat Space keydown neither re-arms nor emits');
  emitPress(first.view, 'blur', {});
  assert.deepEqual(trace, ['start']);
  emitPress(second.view, 'blur', {});
  assert.deepEqual(trace, ['start', 'end', 'cancel']);
  emitPress(element, 'keyup', {
    key: ' ',
    repeat: false,
    isTrusted: false,
    composedPath: () => [element],
  });
  assert.deepEqual(trace, ['start', 'end', 'cancel'], 'Space keyup after blur emits nothing more');

  // Enter confirms entirely at keydown and leaves no armed intent for realm blur to cancel.
  trace.length = 0;
  emitPress(element, 'keydown', { key: 'Enter', repeat: false, isTrusted: false });
  assert.deepEqual(trace, ['start', 'end', 'commit']);
  emitPress(first.view, 'blur', {});
  emitPress(second.view, 'blur', {});
  emitPress(element, 'keyup', {
    key: 'Enter',
    repeat: false,
    isTrusted: false,
    composedPath: () => [element],
  });
  assert.deepEqual(trace, ['start', 'end', 'commit']);
  signal.abort();
});

test('a touch press focuses its element before it commits, unless pointerdown was prevented', () => {
  for (const defaultPrevented of [false, true]) {
    const realm = makeRealm();
    const element = makePressTarget();
    element.ownerDocument = realm;
    element.focus = () => (realm.activeElement = element);
    const signal = new AbortController();
    let focused;
    bindPress(element, signal.signal, { commit: [() => (focused = realm.activeElement)] });
    const touch = { ...pointerEvent(7, [element]), pointerType: 'touch', defaultPrevented };
    emitPress(element, 'pointerdown', touch);
    emitPress(element, 'pointerup', { ...touch, defaultPrevented: false });
    assert.equal(focused, defaultPrevented ? undefined : element);
    signal.abort();
  }
});

test('bindPress pins keyboard confirmation points, repeat policy, ok() gating and click fallback', () => {
  const target = makePressTarget();
  const element = {
    ...target,
    contains: (node) => node === element,
  };
  const view = makePressTarget();
  element.ownerDocument = { defaultView: view };
  const trace = [];
  const listeners = (name) => [() => trace.push(name)];
  let enabled = true;
  const signal = new AbortController();
  bindPress(
    element,
    signal.signal,
    {
      start: listeners('start'),
      end: listeners('end'),
      cancel: listeners('cancel'),
      commit: listeners('commit'),
    },
    () => enabled
  );
  const keyEvent = (key, repeat = false) => ({
    key,
    repeat,
    isTrusted: false,
    composedPath: () => [element],
  });
  const key = (type, value, repeat = false) => emitPress(element, type, keyEvent(value, repeat));

  // Enter commits on keydown (never deferred to keyup), and repeats each emit a full cycle.
  key('keydown', 'Enter');
  assert.deepEqual(trace.splice(0), ['start', 'end', 'commit']);
  key('keydown', 'Enter', true);
  key('keydown', 'Enter', true);
  assert.deepEqual(trace.splice(0), ['start', 'end', 'commit', 'start', 'end', 'commit']);
  key('keyup', 'Enter');
  assert.deepEqual(trace.splice(0), []);

  // Space arms once on initial keydown, ignores repeats and commits once on keyup.
  key('keydown', ' ');
  assert.deepEqual(trace.splice(0), ['start']);
  key('keydown', ' ', true);
  key('keydown', ' ', true);
  assert.deepEqual(trace.splice(0), []);
  key('keyup', ' ');
  assert.deepEqual(trace.splice(0), ['end', 'commit']);
  key('keyup', ' ');
  assert.deepEqual(trace.splice(0), []);

  // Enter while Space is armed completes synchronously without clobbering Space's armed state.
  key('keydown', ' ');
  assert.deepEqual(trace.splice(0), ['start']);
  key('keydown', 'Enter');
  assert.deepEqual(trace.splice(0), ['start', 'end', 'commit']);
  key('keyup', 'Enter');
  assert.deepEqual(trace.splice(0), []);
  key('keyup', ' ');
  assert.deepEqual(trace.splice(0), ['end', 'commit']);

  // Cancel paths end before cancel and never commit.
  key('keydown', ' ');
  emitPress(element, 'keydown', keyEvent('Escape'));
  assert.deepEqual(trace.splice(0), ['start', 'end', 'cancel']);
  key('keydown', ' ');
  emitPress(element, 'focusout', { relatedTarget: {} });
  assert.deepEqual(trace.splice(0), ['start', 'end', 'cancel']);
  key('keydown', ' ');
  emitPress(view, 'blur', {});
  assert.deepEqual(trace.splice(0), ['start', 'end', 'cancel']);

  // Disabled targets (ok() === false) emit nothing for Enter, Space, repeats or keyups.
  enabled = false;
  key('keydown', 'Enter');
  key('keydown', 'Enter', true);
  key('keyup', 'Enter');
  key('keydown', ' ');
  key('keydown', ' ', true);
  key('keyup', ' ');
  assert.deepEqual(trace.splice(0), []);

  // Zero-detail click fallback emits one bare commit while enabled and none when disabled.
  emitPress(element, 'click', { detail: 0, isTrusted: false });
  assert.deepEqual(trace.splice(0), []);
  enabled = true;
  emitPress(element, 'click', { detail: 0, isTrusted: false });
  assert.deepEqual(trace.splice(0), ['commit']);
  emitPress(element, 'click', { detail: 1, isTrusted: true });
  assert.deepEqual(trace.splice(0), []);
  emitPress(element, 'click', { detail: 0, isTrusted: false });
  assert.deepEqual(trace.splice(0), ['commit']);
  signal.abort();
});

test('bindPress attaches element gestures even when the initial ownerDocument has no view', () => {
  const second = makeRealm();
  const trace = [];
  const listeners = (name) => [() => trace.push(name)];
  const element = makePressTarget();
  element.ownerDocument = { defaultView: null };
  const signal = new AbortController();
  bindPress(element, signal.signal, {
    start: listeners('start'),
    end: listeners('end'),
    cancel: listeners('cancel'),
  });

  element.ownerDocument = second;
  emitPress(element, 'pointerdown', pointerEvent(3, [element]));
  emitPress(second.view, 'pointerup', pointerEvent(3, [second.view]));
  assert.deepEqual(trace, ['start', 'end', 'cancel']);
  signal.abort();
});
