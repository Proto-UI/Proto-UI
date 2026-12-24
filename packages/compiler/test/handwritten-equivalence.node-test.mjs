// Generated React and Vue components behave like independent handwritten ones: the same state, DOM,
// events and number of renders after each step, and the same released handle. Each mutant of the
// handwritten source shows that the trace sees the difference. Web Components have their own files,
// which also disconnect and reconnect the element in a browser.
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import path from 'node:path';
import test from 'node:test';
import { createProtoProgram } from '../src/frontend.ts';
import { produceComponentIR } from '../src/producer.ts';
import { readHandle } from './fixtures/handle-read.mjs';
import { loadGenerated } from './fixtures/load-generated.mjs';
import { loadCompiled, mount, openDom, repoRoot } from './fixtures/web-hosts.mjs';

const require = createRequire(import.meta.url);
const { window } = openDom();
test.after(() => window.happyDOM.close());

const pointer = (type) => ({
  act: (button) => button.dispatchEvent(new window.Event(type, { bubbles: true })),
});
const click = (detail = 0) => ({
  act: (button) =>
    button.dispatchEvent(
      new window.MouseEvent('click', { bubbles: true, cancelable: true, detail })
    ),
});
const activate = { call: 'activate' };

const resting = { hovered: false, pressed: false, moves: 0, leaves: 0, commits: 0 };
const left = { ...resting, moves: 1, leaves: 1 };
const firstLeft = [{ pressed: true }, { ...resting, moves: 1 }];
const lastLeft = [{ pressed: false }, { ...left, commits: 1 }];
const off = { active: false, disabled: false };
const on = { active: true, disabled: false };
const text = {
  Pressable: ({ hovered, pressed }) => (pressed ? 'pressed' : hovered ? 'hovered' : 'resting'),
  ControlledToggle: ({ active }) => (active ? 'On' : 'Off'),
};

/** Each step gives the state after it, and how often the part has rendered. */
const scenarios = {
  pressable: {
    name: 'Pressable',
    source: 'packages/compiler/test/fixtures/authoring-pointer/pressable.proto.ts.txt',
    className: 'pressable',
    event: 'left',
    props: { disabled: false },
    initial: resting,
    steps: [
      [pointer('pointerenter'), { ...resting, hovered: true }, 2],
      [pointer('pointermove'), { ...resting, hovered: true, moves: 1 }, 3],
      [pointer('pointerdown'), { ...resting, hovered: true, moves: 1, pressed: true }, 4],
      [pointer('pointerleave'), left, 5, firstLeft],
      [{ props: { disabled: true } }, left, 6],
      [pointer('pointerenter'), left, 6],
      [pointer('pointerdown'), left, 6],
      [{ props: { disabled: false } }, left, 7],
      [pointer('pointerenter'), { ...left, hovered: true }, 8],
      [pointer('pointerdown'), { ...left, hovered: true, pressed: true }, 9],
      [pointer('pointerup'), { ...left, hovered: true }, 10],
      [pointer('pointercancel'), left, 11],
      [pointer('pointerenter'), { ...left, hovered: true }, 12],
      [click(), { ...left, hovered: true, commits: 1 }, 13],
      // The browser sends this click after the pointer press, which has already committed.
      [click(1), { ...left, hovered: true, commits: 1 }, 13],
      [pointer('pointerleave'), { ...left, leaves: 2, commits: 1 }, 14, lastLeft],
    ],
  },
  'uncontrolled toggle': {
    name: 'ControlledToggle',
    source: 'internal/compiler/examples/controlled-toggle.proto.ts.txt',
    className: 'authoring-toggle',
    event: 'activeChange',
    props: { defaultActive: true, disabled: false },
    initial: on,
    steps: [
      [click(), off, 2, [{ active: false }, off]],
      [activate, on, 3, [{ active: true }, on]],
      [{ props: { defaultActive: true, disabled: true } }, { ...on, disabled: true }, 4],
      [activate, { ...on, disabled: true }, 4],
      [{ props: { defaultActive: true, disabled: false } }, on, 5],
    ],
  },
  'controlled toggle': {
    name: 'ControlledToggle',
    source: 'internal/compiler/examples/controlled-toggle.proto.ts.txt',
    className: 'authoring-toggle',
    event: 'activeChange',
    props: { active: false, defaultActive: true, disabled: false },
    initial: off,
    steps: [
      [activate, off, 1, [{ active: true }, off]],
      [{ props: { active: true, defaultActive: true, disabled: false } }, on, 2],
      [activate, on, 2, [{ active: false }, on]],
      [{ props: { active: true, disabled: true } }, { ...on, disabled: true }, 3],
      [activate, { ...on, disabled: true }, 3],
      [{ props: { active: false, disabled: false } }, off, 4],
    ],
  },
};

const twice = (code) => [`style: ${code},`, `style: (${code}, ${code}),`];
const uncommitted = "return { status: 'committed' };\n";
/** Mutants of the handwritten source: a second projection, no disabled guard, no owner guard. */
const hosts = {
  react: {
    pressable: [
      twice('props.styleProjection?.(projection())'),
      ['const blocked = () => props.disabled === true;', 'const blocked = () => false;'],
    ],
    'uncontrolled toggle': [
      twice('props.styleProjection?.(projection())'),
      [`        if (input.disabled === true) ${uncommitted}`, ''],
    ],
    'controlled toggle': [['        if (!controlled) {', '        if (true) {']],
  },
  vue3: {
    pressable: [
      twice('props.styleProjection?.(projection())'),
      ['const blocked = () => props.disabled === true;', 'const blocked = () => false;'],
    ],
    'uncontrolled toggle': [
      twice('project()'),
      [`      if (props.disabled === true) ${uncommitted}`, ''],
    ],
  },
  vue2: {
    pressable: [
      twice('styleProjection?.(projection())'),
      ['const blocked = () => vm.disabled === true;', 'const blocked = () => false;'],
    ],
    'uncontrolled toggle': [
      twice('styleProjection?.(Object.freeze({ active, disabled }))'),
      [`      if (disabled) ${uncommitted}`, ''],
    ],
  },
};

function produce({ source, name }) {
  const fileName = path.join(repoRoot, source);
  const project = path.join(path.dirname(fileName), 'tsconfig.json');
  const program = createProtoProgram({
    rootNames: [fileName],
    currentDirectory: repoRoot,
    project,
  });
  const produced = produceComponentIR(program, { fileName, publicName: name });
  assert.equal(produced.status, 'produced', JSON.stringify(produced.diagnostics));
  return produced.component;
}

const loadHandwritten = (target, code) =>
  loadGenerated(
    code,
    target === 'react'
      ? { react: require('react') }
      : { vue: require(target === 'vue3' ? 'vue' : 'vue2') },
    { performance }
  );

async function trace(target, use, { props, event, initial, steps }) {
  const names = Object.keys(initial);
  const renders = [];
  const events = [];
  const read = (from) => Object.fromEntries(names.map((name) => [name, from[name]]));
  const styleProjection = (state) => {
    renders.push([read(state), Object.isFrozen(state)]);
    return {};
  };
  let mounted;
  const listen = (detail) =>
    events.push([{ ...detail }, read(mounted.handle('part')), Object.isFrozen(detail)]);
  const inputs = (props) => ({ ...props, styleProjection });
  const tree = { name: 'part', use, props: inputs(props), events: { [event]: listen } };
  mounted = await mount(target, tree);
  const button = mounted.host.querySelector('button');
  const capture = (outcome) => ({
    state: read(mounted.handle('part')),
    text: button.textContent,
    type: button.getAttribute('type'),
    className: button.getAttribute('class'),
    renders: renders.length,
    projection: renders.at(-1),
    events: events.splice(0),
    outcome,
  });
  const seen = [capture()];
  for (const [{ props, act, call }] of steps) {
    let outcome;
    if (props) await mounted.setProps(inputs(props));
    else
      await mounted.run(() => {
        if (act) act(button);
        else outcome = mounted.handle('part')[call]().status;
      });
    seen.push(capture(outcome));
  }
  const released = mounted.handle('part');
  await mounted.dispose();
  seen.push([
    ...names.map((name) => readHandle(() => released[name])),
    ...(released.activate ? [released.activate().status] : []),
  ]);
  return seen;
}

function expectedTrace({ name, className, initial, steps }) {
  const disposed = { name: 'DisposedInstanceError', code: 'disposed' };
  const states = [[{}, initial, 1], ...steps];
  return [
    ...states.map(([{ call }, state, renders, event]) => ({
      state,
      text: text[name](state),
      type: 'button',
      className,
      renders,
      projection: [state, true],
      events: event ? [[...event, true]] : [],
      outcome: call && 'committed',
    })),
    [...Object.keys(initial).map(() => disposed), ...(name === 'Pressable' ? [] : ['disposed'])],
  ];
}

for (const [target, mutants] of Object.entries(hosts))
  for (const [id, scenario] of Object.entries(scenarios))
    test(`${target} ${id} behaves like a handwritten component`, async () => {
      const file = `handwritten-${target}-${id.split(' ').at(-1)}.ts${target === 'react' ? 'x' : ''}.in`;
      const handwritten = await readFile(new URL(`./benchmarks/${file}`, import.meta.url), 'utf8');
      assert.doesNotMatch(handwritten, /@proto\.ui\/compiler/, 'the baseline is independent');
      const expected = expectedTrace(scenario);
      const run = (module) => trace(target, module[scenario.name], scenario);
      assert.deepEqual(await run(loadCompiled(target, produce(scenario))), expected);
      assert.deepEqual(await run(loadHandwritten(target, handwritten)), expected);
      for (const [from, to] of mutants[id] ?? []) {
        assert.ok(handwritten.includes(from), from);
        const mutant = loadHandwritten(target, handwritten.replace(from, to));
        assert.notDeepEqual(await run(mutant), expected, `the trace does not see: ${to}`);
      }
    });
