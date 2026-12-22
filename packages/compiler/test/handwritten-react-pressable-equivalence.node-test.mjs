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
import { emitReact } from '../src/targets/react.ts';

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
Object.defineProperty(globalThis, 'IS_REACT_ACT_ENVIRONMENT', {
  configurable: true,
  value: true,
});
test.after(() => window.happyDOM.close());

const React = require('react');
const { createRoot } = require('react-dom/client');
const actions = await import('../src/support/actions.ts');
const elements = await import('../src/support/elements.ts');
const earlier = await import('../src/support/react/earlier.ts');
const values = await import('../src/support/values.ts');
const reactSupport = {
  react: React,
  '@proto.ui/compiler/support/actions': actions,
  '@proto.ui/compiler/support/elements': elements,
  '@proto.ui/compiler/support/react/earlier': earlier,
  '@proto.ui/compiler/support/values': values,
};

const repoRoot = fileURLToPath(new URL('../../../', import.meta.url));
const fixture = path.join(
  repoRoot,
  'packages/compiler/test/fixtures/authoring-pointer/pressable.proto.ts.txt'
);
const project = path.join(
  repoRoot,
  'packages/compiler/test/fixtures/authoring-pointer/tsconfig.json'
);
const handwrittenSource = await readFile(
  new URL('./benchmarks/handwritten-react-pressable.tsx.in', import.meta.url),
  'utf8'
);

function generatedPressable() {
  const result = produceComponentIR(
    createProtoProgram({ rootNames: [fixture], currentDirectory: repoRoot, project }),
    { fileName: fixture, exportName: 'default', publicName: 'Pressable' }
  );
  assert.equal(result.status, 'produced', JSON.stringify(result.diagnostics));
  return emitReact(result.component);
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

function mount(Component, initial) {
  let props = { ...initial };
  const host = window.document.body.appendChild(window.document.createElement('div'));
  const handle = React.createRef();
  const root = createRoot(host);
  const render = () =>
    React.act(async () => {
      root.render(React.createElement(Component, { ...props, ref: handle }));
    });
  return {
    host,
    ready: render,
    current: () => handle.current,
    async publish(patch) {
      props = { ...props, ...patch };
      await render();
    },
    async dispatch(type) {
      await React.act(async () => {
        host.querySelector('button').dispatchEvent(new window.Event(type, { bubbles: true }));
      });
    },
    async click(detail = 0) {
      await React.act(async () => {
        const button = host.querySelector('button');
        button.dispatchEvent(
          new window.MouseEvent('click', { bubbles: true, cancelable: true, detail })
        );
      });
    },
    async dispose() {
      const saved = handle.current;
      await React.act(async () => {
        root.unmount();
      });
      host.remove();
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
  const records = [];
  const renders = [];
  let session;
  session = mount(Component, {
    ...initial,
    styleProjection: (projection) => {
      renders.push({
        hovered: projection.hovered,
        pressed: projection.pressed,
        moves: projection.moves,
        leaves: projection.leaves,
        commits: projection.commits,
        frozen: Object.isFrozen(projection),
      });
      return {
        borderLeftWidth: projection.pressed ? '3px' : projection.hovered ? '2px' : '1px',
      };
    },
    onLeft: (payload) => {
      records.push({
        pressed: payload.pressed,
        frozen: Object.isFrozen(payload),
        observedHovered: session.current().hovered,
        observedPressed: session.current().pressed,
        observedLeaves: session.current().leaves,
      });
    },
  });
  await session.ready();
  const capture = () => {
    const handle = session.current();
    const button = session.host.querySelector('button');
    const last = renders.at(-1);
    return {
      hovered: handle.hovered,
      pressed: handle.pressed,
      moves: handle.moves,
      leaves: handle.leaves,
      commits: handle.commits,
      text: button.textContent,
      type: button.getAttribute('type'),
      className: button.getAttribute('class'),
      renders: renders.length,
      projection: last ? { ...last } : null,
      events: records.map((record) => ({ ...record })),
    };
  };
  const trace = { initial: capture(), timeline: [] };
  for (const [label, step] of steps) {
    await step(session);
    trace.timeline.push({ label, snapshot: capture() });
  }
  const saved = await session.dispose();
  trace.disposed = {
    hovered: readHandle(() => saved.hovered),
    pressed: readHandle(() => saved.pressed),
    moves: readHandle(() => saved.moves),
    leaves: readHandle(() => saved.leaves),
    commits: readHandle(() => saved.commits),
  };
  return trace;
}

const UNCONTROLLED_STEPS = [
  ['enter', (session) => session.dispatch('pointerenter')],
  ['move', (session) => session.dispatch('pointermove')],
  ['down', (session) => session.dispatch('pointerdown')],
  ['leave', (session) => session.dispatch('pointerleave')],
  ['disable-update', (session) => session.publish({ disabled: true })],
  ['disabled-enter', (session) => session.dispatch('pointerenter')],
  ['disabled-down', (session) => session.dispatch('pointerdown')],
  ['enable-update', (session) => session.publish({ disabled: false })],
  ['enter-after-enable', (session) => session.dispatch('pointerenter')],
  ['down-after-enable', (session) => session.dispatch('pointerdown')],
  ['up', (session) => session.dispatch('pointerup')],
  ['cancel', (session) => session.dispatch('pointercancel')],
  ['enter-before-commit', (session) => session.dispatch('pointerenter')],
  ['click', (session) => session.click(0)],
  ['detail-click', (session) => session.click(1)],
  ['leave-after-commit', (session) => session.dispatch('pointerleave')],
];

const projection = (hovered, pressed, moves, leaves, commits) => ({
  hovered,
  pressed,
  moves,
  leaves,
  commits,
  frozen: true,
});
const event = (pressed, observedHovered, observedPressed, observedLeaves) => ({
  pressed,
  frozen: true,
  observedHovered,
  observedPressed,
  observedLeaves,
});
const snapshot = (state, text, renders, events) => ({
  hovered: state.hovered,
  pressed: state.pressed,
  moves: state.moves,
  leaves: state.leaves,
  commits: state.commits,
  text,
  type: 'button',
  className: 'pressable',
  renders,
  projection: projection(
    state.hovered,
    state.pressed,
    state.moves,
    state.leaves,
    state.commits
  ),
  events,
});

const resting = { hovered: false, pressed: false, moves: 0, leaves: 0, commits: 0 };
const hovered = { ...resting, hovered: true };
const moved = { ...hovered, moves: 1 };
const pressed = { ...moved, pressed: true };
const leftPressed = { ...resting, moves: 1, leaves: 1 };
const leftUnpressed = { ...resting, moves: 1, leaves: 2, commits: 1 };

const disposed = {
  hovered: { name: 'DisposedInstanceError', code: 'disposed' },
  pressed: { name: 'DisposedInstanceError', code: 'disposed' },
  moves: { name: 'DisposedInstanceError', code: 'disposed' },
  leaves: { name: 'DisposedInstanceError', code: 'disposed' },
  commits: { name: 'DisposedInstanceError', code: 'disposed' },
};
const firstLeft = event(true, false, false, 0);
const secondLeft = event(false, false, false, 1);

const expectedTrace = {
  initial: snapshot(resting, 'resting', 1, []),
  timeline: [
    { label: 'enter', snapshot: snapshot(hovered, 'hovered', 2, []) },
    { label: 'move', snapshot: snapshot(moved, 'hovered', 3, []) },
    { label: 'down', snapshot: snapshot(pressed, 'pressed', 4, []) },
    {
      label: 'leave',
      snapshot: snapshot(leftPressed, 'resting', 5, [firstLeft]),
    },
    {
      label: 'disable-update',
      snapshot: snapshot(leftPressed, 'resting', 6, [firstLeft]),
    },
    {
      label: 'disabled-enter',
      snapshot: snapshot(leftPressed, 'resting', 6, [firstLeft]),
    },
    {
      label: 'disabled-down',
      snapshot: snapshot(leftPressed, 'resting', 6, [firstLeft]),
    },
    {
      label: 'enable-update',
      snapshot: snapshot(leftPressed, 'resting', 7, [firstLeft]),
    },
    {
      label: 'enter-after-enable',
      snapshot: snapshot({ ...leftPressed, hovered: true }, 'hovered', 8, [firstLeft]),
    },
    {
      label: 'down-after-enable',
      snapshot: snapshot(
        { ...leftPressed, hovered: true, pressed: true },
        'pressed',
        9,
        [firstLeft]
      ),
    },
    {
      label: 'up',
      snapshot: snapshot({ ...leftPressed, hovered: true }, 'hovered', 10, [firstLeft]),
    },
    {
      label: 'cancel',
      snapshot: snapshot(leftPressed, 'resting', 11, [firstLeft]),
    },
    {
      label: 'enter-before-commit',
      snapshot: snapshot({ ...leftPressed, hovered: true }, 'hovered', 12, [firstLeft]),
    },
    {
      label: 'click',
      snapshot: snapshot(
        { ...leftPressed, hovered: true, commits: 1 },
        'hovered',
        13,
        [firstLeft]
      ),
    },
    {
      label: 'detail-click',
      snapshot: snapshot(
        { ...leftPressed, hovered: true, commits: 1 },
        'hovered',
        13,
        [firstLeft]
      ),
    },
    {
      label: 'leave-after-commit',
      snapshot: snapshot(leftUnpressed, 'resting', 14, [firstLeft, secondLeft]),
    },
  ],
  disposed,
};

const traces = (Component) =>
  runScenario(Component, { disabled: false }, UNCONTROLLED_STEPS);

test('React generated Base Button transient states match an independent handwritten host', async (t) => {
  const generatedText = generatedPressable();
  assert.match(generatedText, /forwardRef/);
  assert.match(generatedText, /useInsertionEffect/);
  assert.match(handwrittenSource, /forwardRef/);
  assert.doesNotMatch(
    handwrittenSource,
    /@proto\.ui\/compiler|bindViewEpoch|useRetainedHandle|usePublishedInputs|observeNativeAction/
  );
  const generated = load(generatedText, reactSupport).Pressable;
  const handwritten = load(handwrittenSource, { react: React }).Pressable;
  assert.ok(generated);
  assert.ok(handwritten);
  const generatedTrace = await traces(generated);
  const handwrittenTrace = await traces(handwritten);
  assert.deepEqual(generatedTrace, expectedTrace);
  assert.deepEqual(handwrittenTrace, expectedTrace);
  assert.deepEqual(generatedTrace, handwrittenTrace);

  t.diagnostic(
    `React Pressable source bytes: generated=${Buffer.byteLength(
      generatedText,
      'utf8'
    )} handwritten=${Buffer.byteLength(handwrittenSource, 'utf8')}`
  );
  t.diagnostic(
    `React Pressable host renders: generated=${generatedTrace.timeline.at(-1).snapshot.renders} handwritten=${handwrittenTrace.timeline.at(-1).snapshot.renders}`
  );
});

test('the React equivalence harness rejects extra projection work and an unguarded disabled Pressable', async () => {
  const doubledSource = handwrittenSource.replace(
    'style: props.styleProjection?.(projection()),',
    'style: (props.styleProjection?.(projection()), props.styleProjection?.(projection())),'
  );
  assert.notEqual(doubledSource, handwrittenSource);
  const doubled = load(doubledSource, { react: React }).Pressable;
  const doubledTrace = await traces(doubled);
  assert.notDeepEqual(doubledTrace, expectedTrace);
  assert.equal(doubledTrace.initial.renders, 2);

  const unguardedSource = handwrittenSource.replace(
    'const blocked = () => props.disabled === true;',
    'const blocked = () => false;'
  );
  assert.notEqual(unguardedSource, handwrittenSource);
  const unguarded = load(unguardedSource, { react: React }).Pressable;
  const unguardedTrace = await traces(unguarded);
  assert.notDeepEqual(unguardedTrace, expectedTrace);
});
