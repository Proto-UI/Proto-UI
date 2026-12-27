import assert from 'node:assert/strict';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';
import { createProtoProgram } from '@proto.ui/compiler/frontend';
import { produceComponentIR } from '@proto.ui/compiler/producer';
import { emitters, inputTraces } from './fixtures/input-consumer.mjs';
import { typecheckNativeModule } from './fixtures/typecheck-native.mjs';

const project = new URL('./fixtures/authoring-feedback/tsconfig.json', import.meta.url);
const file = fileURLToPath(new URL('feedback.proto.ts.txt', project));

/** A root whose view input changes without anything drawn changing. */
function panel(body, drawn = `'content'`, publicName = 'Panel') {
  const source = `import { createContextKey, definePrototype, type AxisSample, type DismissReason, type PresenceSample } from '@proto.ui/core/authoring';
    const Lent = createContextKey<number>('Lent');
    export const Panel = definePrototype({ rootSurface: {resolution:{kind:'materialized'},layout:{kind:'explicit',targets:{react:'block',vue3:'block',vue2:'block','web-components':'block',gpui:'box',flutter:'box'}}}, name: 'panel', setup(def) {
      const log = def.expose.event<string>('logged');
      const flag = def.state.define<boolean>('flag', { initialize: () => false });
      const count = def.state.define<number>('count', { initialize: () => 40 });
      def.expose.action('lock', def.action('lock', run => run.set(flag, true)));
      def.expose.action('unlock', def.action('unlock', run => run.set(flag, false)));
      def.expose.action('retime', def.action('retime', run => run.set(count, 500)));
      ${body}
      const spare = def.state.define<number>('spare', { initialize: () => 0 });
      def.expose.action('unrelated', def.action('unrelated', run => run.set(spare, 1)));
      def.expose.action('step', def.action('step', run => run.set(count, 41)));
      return view => [${drawn}];
    } });
    export const Lender = definePrototype({ rootSurface: {resolution:{kind:'host'},layout:{kind:'neutral'}}, name: 'lender', setup(def) {
      const given = def.state.define<number>('given', { initialize: () => 0 });
      def.context.provide(Lent, run => run.get(given));
      def.expose.action('step', def.action('step', run => run.set(given, 1)));
      return view => view.el('section', {}, [view.slot()]);
    } });
    export default definePrototype({ rootSurface: {resolution:{kind:'host'},layout:{kind:'neutral'}}, name: 'pair', setup() {
      return view => view.el('div', {}, [
        view.child(Lender, { key: 'lender', props: {} }),
        view.child(Panel, { key: 'panel', props: {} }),
      ]);
    } });`;
  const result = produceComponentIR(
    createProtoProgram({
      rootNames: [file],
      project: fileURLToPath(project),
      sourceOverrides: { [file]: source },
    }),
    { fileName: file, publicName, exportName: publicName === 'Pair' ? 'default' : publicName }
  );
  assert.equal(result.status, 'produced', JSON.stringify(result.diagnostics));
  return result.component;
}

const AXIS = `
  const blocked = def.derive('blocked', run => run.get(flag));
  def.view.axis({ mode: 'horizontal', disabled: blocked,
    onSample: def.action<[AxisSample], void>('drag', (run, s) => run.emit(log, s.phase)) });`;
const PRESENCE_FOR = (duration) => `
  const shown = def.state.define<boolean>('shown', { initialize: () => true });
  def.expose.action('hide', def.action('hide', run => run.set(shown, false)));
  def.expose.action('show', def.action('show', run => run.set(shown, true)));
  def.view.presence({ mode: 'transition', present: shown, duration: ${duration},
    onSample: def.action<[PresenceSample], void>('phase', (run, s) => run.emit(log, s.phase)) });`;
const PRESENCE = PRESENCE_FOR('count');

async function trace({ target }) {
  const { createElement, createRoot, flushSync, createApp, h, ref, Vue, Panel } = window.consumer;
  const host = document.body.appendChild(document.createElement('main'));
  const steps = [];
  const onLogged = (text) => steps.push(text);
  let panel;
  if (target === 'react') {
    const hold = (value) => (panel = value ?? panel);
    flushSync(() => createRoot(host).render(createElement(Panel, { ref: hold, onLogged })));
  } else if (target === 'vue2') {
    const vm = new Vue({
      render: (create) => create(Panel, { ref: 'panel', on: { logged: onLogged } }),
    }).$mount(host.appendChild(document.createElement('div')));
    panel = vm.$refs.panel.handle;
  } else if (target === 'vue3') {
    const held = ref();
    createApp({ render: () => h(Panel, { ref: held, onLogged }) }).mount(host);
    panel = held.value;
  } else {
    customElements.define('test-panel', Panel);
    panel = document.createElement('test-panel');
    panel.addEventListener('logged', (event) => onLogged(event.detail));
    host.append(panel);
  }
  const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
  await wait(100);
  const root = [...host.querySelectorAll('div')].at(-1);
  Object.assign(root.style, { width: '100px', height: '20px' });
  root.setPointerCapture = root.releasePointerCapture = () => {};
  root.hasPointerCapture = () => false;
  const drag = async (label) => {
    steps.push(label);
    for (const [type, clientX] of [
      ['pointerdown', 10],
      ['pointermove', 50],
      ['pointerup', 50],
    ])
      root.dispatchEvent(
        new PointerEvent(type, {
          clientX,
          clientY: 10,
          pointerId: 1,
          isPrimary: true,
          bubbles: true,
        })
      );
    await wait(20);
  };
  await drag('drag');
  panel.lock();
  await wait(20);
  await drag('locked');
  panel.unlock();
  await wait(20);
  await drag('unlocked');
  if (panel.hide) {
    steps.push('hide');
    panel.hide();
    await wait(10);
    panel.retime();
    await wait(100);
    steps.push(root.textContent);
  }
  return steps;
}

const DRAG = ['start', 'move', 'end'];
const DRAGS = ['drag', ...DRAG, 'locked', 'unlocked', ...DRAG];
const EXIT = ['hide', 'unmounting', 'absent', ''];
const CASES = {
  axis: [AXIS, DRAGS],
  presence: [PRESENCE, ['mounting', 'present', 'drag', 'locked', 'unlocked', ...EXIT]],
  both: [PRESENCE + AXIS, ['mounting', 'present', ...DRAGS, ...EXIT]],
};

test('a view input that nothing draws still commits after its state changes', async (t) => {
  const browser = await chromium.launch({ executablePath: process.env.PUI_CHROMIUM_EXECUTABLE });
  t.after(() => browser.close());
  for (const target of Object.keys(emitters))
    for (const [name, [body, expected]] of Object.entries(CASES))
      await t.test(`${target} ${name}`, async () => {
        const module = emitters[target](panel(body));
        typecheckNativeModule(module, target);
        assert.deepEqual(await inputTraces(browser, target, ['Panel'], { [name]: module }, trace), {
          [name]: expected,
        });
      });
});

const DRAWN = "view.get(shown) ? 'on' : 'off'";

/** Writes around the renders and commits of React. A step names the phase and what the root shows. */
async function writeAround({ name }) {
  const { createElement, createRoot, flushSync, startTransition, StrictMode, Panel } =
    window.consumer;
  const { useLayoutEffect, useState } = window.consumer;
  const host = document.body.appendChild(document.createElement('main'));
  const steps = [];
  let panel;
  const ref = (value) => (panel = value ?? panel);
  const undoing = () => (panel.show(), panel.hide());
  const press = () => {
    const root = host.querySelector('div');
    const at = { clientX: 10, clientY: 10, pointerId: 1, isPrimary: true, bubbles: true };
    for (const type of ['pointerdown', 'pointerup']) root.dispatchEvent(new PointerEvent(type, at));
  };
  let update, retime;
  const Committing = ({ act }) => void useLayoutEffect(() => act?.(), [act]);
  const Slow = () => {
    for (const end = performance.now() + 4; performance.now() < end; );
  };
  const App = () => {
    const [{ act, slow }, set] = useState({ slow: 0 });
    const [extra, setExtra] = useState(0);
    update = set;
    retime = setExtra;
    return [
      createElement(Committing, { key: 'committing', act }),
      createElement(Panel, {
        key: 'panel',
        ref,
        ms: (slow ? 60 : 40) + extra,
        onLogged: (text) => steps.push(`${text} ${shows()}`),
      }),
      ...Array.from({ length: slow }, (_, key) => createElement(Slow, { key })),
    ];
  };
  const shows = () => document.querySelector('div')?.textContent;
  const view = createElement(App);
  const strict = name.endsWith('strict');
  flushSync(() => createRoot(host).render(strict ? createElement(StrictMode, null, view) : view));
  const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
  await wait(100);
  steps.length = 0;
  const batch = (...actions) => flushSync(() => actions.forEach((action) => panel[action]()));
  if (name.startsWith('axis')) {
    const root = host.querySelector('div');
    Object.assign(root.style, { width: '100px', height: '20px' });
    root.setPointerCapture = root.releasePointerCapture = () => {};
    batch('lock', 'unlock');
    if (name.startsWith('axis in a commit')) flushSync(() => update({ act: press, slow: 0 }));
    else press();
  } else if (name.startsWith('during a commit')) {
    flushSync(() => (panel.hide(), update({ act: undoing, slow: 0 })));
  } else if (name.startsWith('during a transition')) {
    startTransition(() => (panel.hide(), update({ slow: 40 })));
    await wait(30);
    startTransition(undoing);
    await wait(500);
  } else if (name.includes('left out')) {
    startTransition(() => (panel.hide(), update({ slow: 40 })));
    await wait(30);
    flushSync(() => retime(5));
    await wait(0);
    steps.push(`committed ${shows()}`);
    await wait(500);
  } else {
    batch('hide');
    if (name.startsWith('undone')) batch('show', 'hide');
  }
  await wait(150);
  return [...steps, shows()];
}

test('a React view follows what its host has committed, whenever a write happens', async (t) => {
  const browser = await chromium.launch({ executablePath: process.env.PUI_CHROMIUM_EXECUTABLE });
  t.after(() => browser.close());
  const exit = ['unmounting off', 'absent off', ''];
  const timed = `const ms = def.props.define({ ms: { type: 'number' as const, default: 40 } }).ms;
    ${PRESENCE_FOR(`def.derive('length', run => run.get(ms))`)}`;
  const cases = {
    exit: [PRESENCE, exit],
    'undone exit': [PRESENCE, exit],
    'during a commit': [PRESENCE, exit],
    // The transition also brings a new prop, which the write during it cannot read yet.
    'during a transition': [timed, exit],
    // An urgent commit does not contain the write of the transition that still renders.
    'left out': [timed, ['committed on', ...exit]],
    'overlay left out': [
      `${timed} def.view.overlay({ open: shown, portal: true });
      def.view.positioning({ x: 0, y: 0 });`,
      ['committed on', ...exit],
    ],
    'axis drag': [AXIS, ['start content', 'end content', 'content'], `'content'`],
    // The root has its new size already, and the last frame has the old one.
    'axis in a commit': [AXIS, ['content'], `'content'`],
  };
  for (const [kind, [body, expected, drawn = DRAWN]] of Object.entries(cases))
    for (const mode of ['plain', 'strict'])
      await t.test(`${kind} ${mode}`, async () => {
        const name = `${kind} ${mode}`;
        const modules = { [name]: emitters.react(panel(body, drawn)) };
        const seen = await inputTraces(browser, 'react', ['Panel'], modules, writeAround, {
          build: mode === 'strict' ? 'development' : 'production',
        });
        assert.deepEqual(seen[name], expected);
      });
});

/** A sibling writes when it has updated, before the `updated` hook of the panel runs. */
async function writeInHook({ target }) {
  const { createApp, h, ref, Vue, Panel } = window.consumer;
  const host = document.body.appendChild(document.createElement('main'));
  const steps = [];
  const shows = () => host.querySelector('div').textContent;
  const onLogged = (text) => steps.push(`${text} ${shows()}`);
  let hide, step;
  const updated = () => hide();
  if (target === 'vue2') {
    // Vue 2 runs the hooks of one flush from the last component to the first.
    const render = function (create) {
      return create('i', [this.ms]);
    };
    const Sibling = { props: ['ms'], render, updated };
    const vm = new Vue({
      data: { ms: 40 },
      render(create) {
        const on = { logged: onLogged };
        const drawn = [create(Panel, { ref: 'panel', props: { ms: this.ms }, on })];
        return create('section', [...drawn, create(Sibling, { props: { ms: this.ms } })]);
      },
    }).$mount(host.appendChild(document.createElement('div')));
    hide = () => vm.$refs.panel.handle.hide();
    step = () => vm.ms++;
  } else {
    const [held, ms] = [ref(), ref(40)];
    const sibling = () => h('i', { title: ms.value, onVnodeUpdated: updated });
    createApp({
      render: () => [sibling(), h(Panel, { ref: held, ms: ms.value, onLogged })],
    }).mount(host);
    hide = () => held.value.hide();
    step = () => ms.value++;
  }
  const wait = (time) => new Promise((resolve) => setTimeout(resolve, time));
  await wait(100);
  steps.length = 0;
  step();
  await wait(150);
  return [...steps, shows()];
}

test('a Vue view follows what it drew when another component writes before its commit', async (t) => {
  const browser = await chromium.launch({ executablePath: process.env.PUI_CHROMIUM_EXECUTABLE });
  t.after(() => browser.close());
  const body = `const ms = def.props.define({ ms: { type: 'number' as const, default: 40 } }).ms;
    ${PRESENCE_FOR(`def.derive('length', run => run.get(ms))`)}`;
  for (const target of ['vue2', 'vue3']) {
    const modules = { exit: emitters[target](panel(body, DRAWN)) };
    const seen = await inputTraces(browser, target, ['Panel'], modules, writeInHook);
    assert.deepEqual(seen.exit, ['unmounting off', 'absent off', ''], target);
  }
});

const level = {
  state: ['', '(run.get(count) - 40)'],
  context: ['const lent = def.context.consume(Lent);', 'run.get(lent)'],
};
const AXIS_BY = (value) => `
  def.view.axis({ mode: 'horizontal', disabled: def.derive('off', run => ${value} > 0),
    onSample: def.action<[AxisSample], void>('drag', () => {}) });`;
const HIT_BY = (value) => `
  const mode = def.derive<'participating' | 'passthrough'>('mode',
    run => ${value} > 0 ? 'passthrough' : 'participating');
  def.view.hitParticipation({ mode });`;
const OVERLAY_BY = (value) => `
  def.view.overlay({ open: true, portal: true });
  def.view.positioning({ x: def.derive('x', run => 120 + 60 * ${value}), y: 10 });`;

/** Steps the value the view input follows, after a write to a state that nothing uses. */
async function follow({ target, name }) {
  const { createElement, createRoot, flushSync, createApp, h, ref, Vue, Panel, Lender } =
    window.consumer;
  const host = document.body.appendChild(document.createElement('main'));
  let panel, lender;
  if (target === 'react') {
    const [holdPanel, holdLender] = [(v) => (panel = v ?? panel), (v) => (lender = v ?? lender)];
    const inner = createElement(Panel, { ref: holdPanel });
    flushSync(() => createRoot(host).render(createElement(Lender, { ref: holdLender }, inner)));
  } else if (target === 'vue2') {
    const vm = new Vue({
      render: (create) => create(Lender, { ref: 'lender' }, [create(Panel, { ref: 'panel' })]),
    }).$mount(host.appendChild(document.createElement('div')));
    [panel, lender] = [vm.$refs.panel.handle, vm.$refs.lender.handle];
  } else if (target === 'vue3') {
    const [p, l] = [ref(), ref()];
    createApp({ render: () => h(Lender, { ref: l }, () => h(Panel, { ref: p })) }).mount(host);
    [panel, lender] = [p.value, l.value];
  } else {
    customElements.define('test-lender', Lender);
    customElements.define('test-panel', Panel);
    lender = document.createElement('test-lender');
    lender.append((panel = document.createElement('test-panel')));
    host.append(lender);
  }
  const wait = () => new Promise((resolve) => setTimeout(resolve, 60));
  await wait();
  const root = [...document.querySelectorAll('div')]
    .filter((n) => n.textContent === 'content')
    .at(-1);
  Object.assign(root.style, { width: '40px', height: '20px' });
  await wait();
  const box = root.getBoundingClientRect.bind(root);
  let measured = 0;
  root.getBoundingClientRect = () => (measured++, box());
  const look = () => [root.style.touchAction, root.style.pointerEvents, Math.round(box().left)];
  const before = look();
  panel.unrelated();
  await wait();
  const unrelated = measured;
  await (name.endsWith('context') ? lender : panel).step();
  await wait();
  const after = look();
  return { changed: before.map((value, index) => !Object.is(value, after[index])), unrelated };
}

test('a view input follows a state or a Context value that nothing draws', async (t) => {
  const browser = await chromium.launch({ executablePath: process.env.PUI_CHROMIUM_EXECUTABLE });
  t.after(() => browser.close());
  const cases = {
    axis: [AXIS_BY, [true, false, false]],
    hit: [HIT_BY, [false, true, false]],
    overlay: [OVERLAY_BY, [false, false, true]],
  };
  for (const target of Object.keys(emitters))
    for (const [kind, [body, changed]] of Object.entries(cases))
      for (const [from, [declare, value]] of Object.entries(level))
        await t.test(`${target} ${kind} by ${from}`, async () => {
          const name = `${kind} ${from}`;
          const modules = {
            [name]: emitters[target](panel(declare + body(value), "'content'", 'Pair')),
          };
          const seen = await inputTraces(browser, target, ['Panel', 'Lender'], modules, follow);
          assert.deepEqual(seen[name].changed, changed);
          // Vue measures the root once per render of it, and this write changes nothing it uses.
          if (target.startsWith('vue')) assert.equal(seen[name].unrelated, 0);
        });
});

const LENT = 'const lent = def.context.consume(Lent);';

test('a Vue render reads the view inputs that wait for it and that nothing draws', () => {
  // A field write applies hit participation and focus entry at once. Context has no such write.
  const inputs = {
    geometry: [`def.view.geometry({ mode: 'exact', revision: count });`, ['count']],
    positioning: [`def.view.positioning({ x: count, y: count });`, ['count']],
    focusScope: [`def.view.focusScope({ trap: flag });`, ['flag']],
    focusEntry: [`def.view.focusEntry({ disabled: flag });`, []],
    lentFocusEntry: [
      `${LENT} def.view.focusEntry({ disabled: def.derive('off', run => run.get(lent) > 0) });`,
      ['Lent'],
    ],
    lentHit: [
      `${LENT} const mode = def.derive<'participating' | 'passthrough'>('mode',
        run => run.get(lent) > 0 ? 'passthrough' : 'participating'); def.view.hitParticipation({ mode });`,
      ['Lent'],
    ],
    overlay: [
      `const dismiss = def.action<[DismissReason], void>('dismiss', () => {});
        def.view.overlay({ open: true }); def.view.positioning({ x: count, y: 0 });
        def.view.boundary({ closeOnEscape: flag, onDismiss: dismiss });`,
      ['count', 'flag'],
    ],
  };
  const drawn = "view.get(flag) ? (view.get(count) === 1 ? 'one' : 'many') : 'none'";
  for (const target of ['vue2', 'vue3'])
    for (const [name, [body, expected]] of Object.entries(inputs)) {
      const reads = (ir) =>
        [...emitters[target](ir).matchAll(/^ *void (.*);$/gm)].flatMap(
          ([, read]) => read.match(/flag|count|Lent/) ?? []
        );
      assert.deepEqual(reads(panel(body)), expected, `${target} ${name}`);
      // An overlay draws nothing while it is closed, so what its view draws does not count.
      // Only flag is always read: count is confined to the true branch of the choice.
      // Neither fragment nor element children change that dependency boundary.
      for (const [shape, content] of [
        ['choice', drawn],
        ['fragment', `[${drawn}]`],
        ['element', `view.el('span', {}, [${drawn}])`],
      ])
        assert.deepEqual(
          reads(panel(body, content)),
          name === 'overlay' ? expected : expected.filter((read) => read !== 'flag'),
          `${target} drawn ${name} (${shape})`
        );
    }
});
