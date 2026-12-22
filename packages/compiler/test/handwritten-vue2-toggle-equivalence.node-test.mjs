import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';
import { Window } from 'happy-dom';
import { createProtoProgram } from '../src/frontend.ts';
import { produceComponentIR } from '../src/producer.ts';
import { emitVue2 } from '../src/targets/vue2.ts';

const require = createRequire(import.meta.url);
const window = new Window({ url: 'http://localhost/' });
for (const name of [
  'window',
  'document',
  'HTMLElement',
  'Element',
  'SVGElement',
  'CustomEvent',
  'Event',
  'MouseEvent',
  'Node',
  'navigator',
  'MutationObserver',
])
  Object.defineProperty(globalThis, name, {
    configurable: true,
    value: name === 'window' ? window : window[name],
  });
test.after(() => window.happyDOM.close());

const Vue = require('vue2');
const repoRoot = fileURLToPath(new URL('../../../', import.meta.url));
const fixture = path.join(repoRoot, 'internal/compiler/examples/controlled-toggle.proto.ts.txt');
const project = path.join(repoRoot, 'internal/compiler/examples/tsconfig.json');
const handwrittenSource = await readFile(
  new URL('./benchmarks/handwritten-vue2-toggle.ts.in', import.meta.url),
  'utf8'
);

function generatedToggle() {
  const result = produceComponentIR(
    createProtoProgram({ rootNames: [fixture], currentDirectory: repoRoot, project }),
    { fileName: fixture, exportName: 'default', publicName: 'ControlledToggle' }
  );
  assert.equal(result.status, 'produced', JSON.stringify(result.diagnostics));
  return emitVue2(result.component);
}

function load(text, dependencies = {}) {
  const { outputText } = ts.transpileModule(text, {
    compilerOptions: {
      target: ts.ScriptTarget.ES2022,
      module: ts.ModuleKind.CommonJS,
      esModuleInterop: true,
    },
  });
  const module = { exports: {} };
  new Function('require', 'module', 'exports', 'performance', outputText)(
    (name) => (Object.hasOwn(dependencies, name) ? dependencies[name] : require(name)),
    module,
    module.exports,
    performance
  );
  return module.exports;
}

const settle = async () => {
  await Vue.nextTick();
  await new Promise((resolve) => setImmediate(resolve));
};

function mount(Component, initial) {
  const { onActiveChange, ...values } = initial;
  let props = { ...values };
  const root = window.document.createElement('div');
  window.document.body.appendChild(root);
  const mountPoint = window.document.createElement('div');
  root.appendChild(mountPoint);
  const vm = new Vue({
    data: () => ({ frame: props }),
    render(h) {
      return h(Component, {
        props: this.frame,
        ref: 'toggle',
        on: { 'active-change': (payload) => onActiveChange(payload) },
      });
    },
  }).$mount(mountPoint);
  const current = () => vm.$refs.toggle?.handle;
  return {
    host: root,
    current,
    async publish(patch) {
      props = { ...props, ...patch };
      vm.frame = props;
      await settle();
    },
    async invoke(name) {
      const outcome = current()[name]();
      await settle();
      return outcome;
    },
    async click() {
      root.querySelector('button').click();
      await settle();
    },
    async dispose() {
      const saved = current();
      vm.$destroy();
      await settle();
      return saved;
    },
  };
}

function readHandle(read) {
  try {
    return { value: read() };
  } catch (error) {
    return { name: error.name, code: error.code };
  }
}

async function runScenario(Component, initial, steps) {
  const events = [];
  const renders = [];
  let session;
  session = mount(Component, {
    ...initial,
    styleProjection: (projection) => {
      renders.push({
        active: projection.active,
        disabled: projection.disabled,
        frozen: Object.isFrozen(projection),
      });
      return { borderLeftWidth: projection.active ? '3px' : '1px' };
    },
    onActiveChange: (payload) => {
      events.push({
        active: payload.active,
        frozen: Object.isFrozen(payload),
        observedActive: session.current().active,
        observedDisabled: session.current().disabled,
      });
    },
  });
  await settle();
  const capture = () => {
    const handle = session.current();
    const button = session.host.querySelector('button');
    const last = renders.at(-1);
    return {
      active: handle.active,
      disabled: handle.disabled,
      text: button.textContent,
      type: button.getAttribute('type'),
      className: button.getAttribute('class'),
      renders: renders.length,
      projection: last ? { ...last } : null,
      events: events.map((event) => ({ ...event })),
    };
  };
  const trace = { initial: capture(), timeline: [] };
  for (const [label, step] of steps) {
    const outcome = await step(session);
    trace.timeline.push({ label, outcome, snapshot: capture() });
  }
  const saved = await session.dispose();
  trace.disposed = {
    active: readHandle(() => saved.active),
    disabled: readHandle(() => saved.disabled),
    activate: saved.activate().status,
  };
  return trace;
}

const UNCONTROLLED_STEPS = [
  [
    'click',
    async (session) => {
      await session.click();
      return null;
    },
  ],
  ['activate', async (session) => (await session.invoke('activate')).status],
  [
    'disable-update',
    async (session) => {
      await session.publish({ disabled: true });
      return null;
    },
  ],
  ['disabled-activate', async (session) => (await session.invoke('activate')).status],
  [
    'enable-update',
    async (session) => {
      await session.publish({ disabled: false });
      return null;
    },
  ],
];

const CONTROLLED_STEPS = [
  ['request', async (session) => (await session.invoke('activate')).status],
  [
    'accept-update',
    async (session) => {
      await session.publish({ active: true });
      return null;
    },
  ],
  ['reject-request', async (session) => (await session.invoke('activate')).status],
  [
    'disable-update',
    async (session) => {
      await session.publish({ active: true, disabled: true });
      return null;
    },
  ],
  ['disabled-activate', async (session) => (await session.invoke('activate')).status],
  [
    'enable-update',
    async (session) => {
      await session.publish({ active: false, disabled: false });
      return null;
    },
  ],
];

const event = (active, observedActive, observedDisabled = false) => ({
  active,
  frozen: true,
  observedActive,
  observedDisabled,
});
const projection = (active, disabled) => ({ active, disabled, frozen: true });
const snapshot = (active, disabled, text, renders, events) => ({
  active,
  disabled,
  text,
  type: 'button',
  className: 'authoring-toggle',
  renders,
  projection: projection(active, disabled),
  events,
});
const disposed = {
  active: { name: 'DisposedInstanceError', code: 'disposed' },
  disabled: { name: 'DisposedInstanceError', code: 'disposed' },
  activate: 'disposed',
};

const clickEvents = [event(false, false)];
const activatedEvents = [...clickEvents, event(true, true)];
const expectedUncontrolled = {
  initial: snapshot(true, false, 'On', 1, []),
  timeline: [
    { label: 'click', outcome: null, snapshot: snapshot(false, false, 'Off', 2, clickEvents) },
    {
      label: 'activate',
      outcome: 'committed',
      snapshot: snapshot(true, false, 'On', 3, activatedEvents),
    },
    {
      label: 'disable-update',
      outcome: null,
      snapshot: snapshot(true, true, 'On', 4, activatedEvents),
    },
    {
      label: 'disabled-activate',
      outcome: 'committed',
      snapshot: snapshot(true, true, 'On', 4, activatedEvents),
    },
    {
      label: 'enable-update',
      outcome: null,
      snapshot: snapshot(true, false, 'On', 5, activatedEvents),
    },
  ],
  disposed,
};

const requestEvents = [event(true, false)];
const rejectedEvents = [...requestEvents, event(false, true)];
const expectedControlled = {
  initial: snapshot(false, false, 'Off', 1, []),
  timeline: [
    {
      label: 'request',
      outcome: 'committed',
      snapshot: snapshot(false, false, 'Off', 1, requestEvents),
    },
    {
      label: 'accept-update',
      outcome: null,
      snapshot: snapshot(true, false, 'On', 2, requestEvents),
    },
    {
      label: 'reject-request',
      outcome: 'committed',
      snapshot: snapshot(true, false, 'On', 2, rejectedEvents),
    },
    {
      label: 'disable-update',
      outcome: null,
      snapshot: snapshot(true, true, 'On', 3, rejectedEvents),
    },
    {
      label: 'disabled-activate',
      outcome: 'committed',
      snapshot: snapshot(true, true, 'On', 3, rejectedEvents),
    },
    {
      label: 'enable-update',
      outcome: null,
      snapshot: snapshot(false, false, 'Off', 4, rejectedEvents),
    },
  ],
  disposed,
};

async function traces(Component) {
  return {
    uncontrolled: await runScenario(
      Component,
      { defaultActive: true, disabled: false },
      UNCONTROLLED_STEPS
    ),
    controlled: await runScenario(
      Component,
      { active: false, defaultActive: true, disabled: false },
      CONTROLLED_STEPS
    ),
  };
}

test('Vue 2 generated Toggle matches an independent handwritten host through initialization, updates and activation', async (t) => {
  const generatedText = generatedToggle();
  assert.match(generatedText, /Vue\.extend\(/);
  assert.match(generatedText, /beforeDestroy/);
  assert.doesNotMatch(generatedText, /defineComponent|shallowRef|onBeforeUnmount/);
  assert.match(handwrittenSource, /Vue\.extend\(/);
  assert.match(handwrittenSource, /beforeDestroy/);
  assert.doesNotMatch(
    handwrittenSource,
    /@proto\.ui\/compiler|defineComponent|shallowRef|onBeforeUnmount/
  );
  const generated = load(generatedText, { vue: Vue }).ControlledToggle;
  const handwritten = load(handwrittenSource, { vue: Vue }).ControlledToggle;
  assert.ok(generated);
  assert.ok(handwritten);
  const expected = { uncontrolled: expectedUncontrolled, controlled: expectedControlled };

  const generatedTrace = await traces(generated);
  const handwrittenTrace = await traces(handwritten);
  assert.deepEqual(generatedTrace, expected);
  assert.deepEqual(handwrittenTrace, expected);
  assert.deepEqual(generatedTrace, handwrittenTrace);

  t.diagnostic(
    `Vue 2 ControlledToggle source bytes: generated=${Buffer.byteLength(
      generatedText,
      'utf8'
    )} handwritten=${Buffer.byteLength(handwrittenSource, 'utf8')}`
  );
  t.diagnostic(
    `Vue 2 ControlledToggle host renders: generated=${JSON.stringify({
      uncontrolled: generatedTrace.uncontrolled.timeline.at(-1).snapshot.renders,
      controlled: generatedTrace.controlled.timeline.at(-1).snapshot.renders,
    })} handwritten=${JSON.stringify({
      uncontrolled: handwrittenTrace.uncontrolled.timeline.at(-1).snapshot.renders,
      controlled: handwrittenTrace.controlled.timeline.at(-1).snapshot.renders,
    })}`
  );
});

test('the Vue 2 equivalence harness rejects extra projection work and a removed disabled commit guard', async () => {
  const doubledSource = handwrittenSource.replace(
    'style: styleProjection?.(Object.freeze({ active, disabled })),',
    'style: (styleProjection?.(Object.freeze({ active, disabled })), styleProjection?.(Object.freeze({ active, disabled }))),'
  );
  assert.notEqual(doubledSource, handwrittenSource);
  const doubled = load(doubledSource, { vue: Vue }).ControlledToggle;
  const doubledTrace = await runScenario(
    doubled,
    { defaultActive: true, disabled: false },
    UNCONTROLLED_STEPS
  );
  assert.notDeepEqual(doubledTrace, expectedUncontrolled);
  assert.equal(doubledTrace.initial.renders, 2);

  const unguardedSource = handwrittenSource.replace(
    "      if (disabled) return { status: 'committed' };\n",
    ''
  );
  assert.notEqual(unguardedSource, handwrittenSource);
  const unguarded = load(unguardedSource, { vue: Vue }).ControlledToggle;
  const unguardedTrace = await runScenario(
    unguarded,
    { defaultActive: true, disabled: false },
    UNCONTROLLED_STEPS
  );
  assert.notDeepEqual(unguardedTrace, expectedUncontrolled);
});
