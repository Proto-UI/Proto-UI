// Bounded deterministic metamorphic, generated-mutation and minimization slice.
//
// The authored component exposes left/right/tick state plus derived parity and caption
// projections. Its transition is a two-branch transaction that appends a piece to one
// field and a parity marker to the other before advancing a counter. Expected snapshots
// come from an independent JavaScript transition model, not compiler IR or emitters.
//
//  - Equivalent authored transforms (helper inlining, inverted branch with swapped arms,
//    alpha-renamed locals/handles, and reordered independent writes) are compiled through
//    the real producer and must match the model on the reference lowering and every web
//    target. Each transform must change the source-level IR structure (ignoring spans).
//  - An inequivalent authored branch swap must be rejected by the same traces on the
//    reference and every target.
//  - Generated-only literal mutations on each target separate an equivalent mutation
//    (string concatenation preserving the same value) from an inequivalent one that changes
//    the rendered caption.
//  - One bounded deterministic minimizer reduces a failing generated-target trace to a
//    1-minimal failing subsequence, retains its reduction trajectory, and is deterministic
//    across runs. It refuses a trace that does not fail.
import assert from 'node:assert/strict';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';
import ts from 'typescript';
import { Window } from 'happy-dom';
import { AUTHORING_DECLARATIONS, createProtoProgram } from '../src/frontend.ts';
import { produceComponentIR } from '../src/producer.ts';
import { validateComponent } from '../src/targets/validate.ts';
import { emitReact } from '../src/targets/react.ts';
import { emitVue2 } from '../src/targets/vue2.ts';
import { emitVue3 } from '../src/targets/vue3.ts';
import { emitWebComponents } from '../src/targets/web-components.ts';
import { lowerReference } from './reference/lower.mjs';

const require = createRequire(import.meta.url);
const window = new Window({ url: 'http://localhost/' });
for (const name of [
  'window',
  'document',
  'HTMLElement',
  'Element',
  'SVGElement',
  'Event',
  'EventTarget',
  'CustomEvent',
  'Node',
  'navigator',
  'MutationObserver',
])
  Object.defineProperty(globalThis, name, {
    configurable: true,
    value: name === 'window' ? window : window[name],
  });
globalThis.IS_REACT_ACT_ENVIRONMENT = true;
test.after(() => window.happyDOM.close());

const flush = () => new Promise((resolve) => setImmediate(resolve));

const IDENTIFIERS = Object.freeze({
  left: 'left',
  right: 'right',
  tick: 'tick',
  label: 'label',
  caption: 'caption',
  reset: 'reset',
  commit: 'commit',
  next: 'next',
  piece: 'piece',
  step: 'step',
});

const RENAMED_IDENTIFIERS = Object.freeze({
  left: 'leftCell',
  right: 'rightCell',
  tick: 'tickCell',
  label: 'labelCell',
  caption: 'captionCell',
  reset: 'resetAction',
  commit: 'commitAction',
  next: 'total',
  piece: 'chunk',
  step: 'delta',
});

function authoredSource({
  ids = IDENTIFIERS,
  inlineHelper = false,
  invertBranch = false,
  swapBranchesOnly = false,
  reorder = false,
} = {}) {
  const helper = inlineHelper
    ? ''
    : `function formatCaption(left: string, right: string, label: string): string {
  return label + '/' + left + ':' + right;
}

`;
  const caption = inlineHelper
    ? `read.get(${ids.label}) + '/' + read.get(${ids.left}) + ':' + read.get(${ids.right})`
    : `formatCaption(read.get(${ids.left}), read.get(${ids.right}), read.get(${ids.label}))`;
  const even = [
    `        run.set(${ids.left}, run.get(${ids.left}) + ${ids.piece});`,
    `        run.set(${ids.right}, run.get(${ids.right}) + '|even');`,
  ];
  const odd = [
    `        run.set(${ids.right}, run.get(${ids.right}) + ${ids.piece});`,
    `        run.set(${ids.left}, run.get(${ids.left}) + '|odd');`,
  ];
  if (reorder) {
    even.reverse();
    odd.reverse();
  }
  let condition = `${ids.next} % 2 === 0`;
  let thenBranches = even;
  let elseBranches = odd;
  if (invertBranch) {
    condition = `${ids.next} % 2 !== 0`;
    thenBranches = odd;
    elseBranches = even;
  } else if (swapBranchesOnly) {
    thenBranches = odd;
    elseBranches = even;
  }
  const writeTick = `      run.set(${ids.tick}, ${ids.next});`;
  const branch = `      if (${condition}) {
${thenBranches.join('\n')}
      } else {
${elseBranches.join('\n')}
      }`;
  const commitBody = reorder ? `${writeTick}\n${branch}` : `${branch}\n${writeTick}`;
  return `import { definePrototype } from '@proto.ui/core/authoring';

${helper}export default definePrototype({
  name: 'metamorphic-ledger',
  setup(def) {
    const ${ids.left} = def.state.define<string>('left', { initialize: () => '' });
    const ${ids.right} = def.state.define<string>('right', { initialize: () => '' });
    const ${ids.tick} = def.state.define<number>('tick', { initialize: () => 0 });
    const ${ids.label} = def.derive('label', read =>
      read.get(${ids.tick}) % 2 === 0 ? 'even' : 'odd'
    );
    const ${ids.caption} = def.derive('caption', read =>
      ${caption}
    );
    const ${ids.reset} = def.action('reset', run => {
      run.set(${ids.left}, '');
      run.set(${ids.right}, '');
      run.set(${ids.tick}, 0);
    });
    const ${ids.commit} = def.action('commit', (run, ${ids.piece}: string, ${ids.step}: number) => {
      const ${ids.next} = run.get(${ids.tick}) + ${ids.step};
${commitBody}
    });
    def.expose.state('left', ${ids.left});
    def.expose.state('right', ${ids.right});
    def.expose.state('tick', ${ids.tick});
    def.expose.state('label', ${ids.label});
    def.expose.state('caption', ${ids.caption});
    def.expose.action('reset', ${ids.reset});
    def.expose.action('commit', ${ids.commit});
    return view => view.el('span', {}, [view.get(${ids.caption})]);
  },
});
`;
}

const BASE_SOURCE = authoredSource();
const VARIANTS = [
  { name: 'baseline', source: BASE_SOURCE },
  { name: 'inline-helper', source: authoredSource({ inlineHelper: true }) },
  { name: 'inverted-branch', source: authoredSource({ invertBranch: true }) },
  { name: 'renamed-locals', source: authoredSource({ ids: RENAMED_IDENTIFIERS }) },
  { name: 'reordered-writes', source: authoredSource({ reorder: true }) },
];

const INITIAL_STATE = Object.freeze({ left: '', right: '', tick: 0 });
const OP = Object.freeze({
  reset: Object.freeze({
    key: 'reset',
    label: 'reset()',
    target: 'reset',
    args: Object.freeze([]),
  }),
  a: Object.freeze({
    key: 'a',
    label: "commit('a', 1)",
    target: 'commit',
    args: Object.freeze(['a', 1]),
    piece: 'a',
    step: 1,
  }),
  b: Object.freeze({
    key: 'b',
    label: "commit('b', 2)",
    target: 'commit',
    args: Object.freeze(['b', 2]),
    piece: 'b',
    step: 2,
  }),
  c: Object.freeze({
    key: 'c',
    label: "commit('c', -1)",
    target: 'commit',
    args: Object.freeze(['c', -1]),
    piece: 'c',
    step: -1,
  }),
  d: Object.freeze({
    key: 'd',
    label: "commit('', 0)",
    target: 'commit',
    args: Object.freeze(['', 0]),
    piece: '',
    step: 0,
  }),
});

const TRACES = Object.freeze([
  Object.freeze([]),
  Object.freeze([OP.reset]),
  Object.freeze([OP.a]),
  Object.freeze([OP.b]),
  Object.freeze([OP.c]),
  Object.freeze([OP.d]),
  Object.freeze([OP.a, OP.a]),
  Object.freeze([OP.a, OP.b]),
  Object.freeze([OP.b, OP.c]),
  Object.freeze([OP.c, OP.d]),
  Object.freeze([OP.a, OP.reset, OP.d]),
  Object.freeze([OP.a, OP.c, OP.b, OP.reset, OP.a, OP.d]),
]);

function transition(state, op) {
  if (op.key === 'reset') return INITIAL_STATE;
  const next = state.tick + op.step;
  if (next % 2 === 0)
    return { left: state.left + op.piece, right: state.right + '|even', tick: next };
  return { left: state.left + '|odd', right: state.right + op.piece, tick: next };
}

function expectedSnapshot(state) {
  const label = state.tick % 2 === 0 ? 'even' : 'odd';
  return {
    left: state.left,
    right: state.right,
    tick: state.tick,
    label,
    caption: label + '/' + state.left + ':' + state.right,
  };
}

const SNAPSHOT_FIELDS = ['left', 'right', 'tick', 'label', 'caption'];

function structural(value) {
  if (Array.isArray(value)) return value.map(structural);
  if (value && typeof value === 'object') {
    const out = {};
    for (const [key, item] of Object.entries(value)) {
      if (key === 'source') continue;
      out[key] = structural(item);
    }
    return out;
  }
  return value;
}

async function compile(sourceText) {
  const directory = await mkdtemp(path.join(tmpdir(), 'proto-metamorphic-'));
  try {
    await writeFile(path.join(directory, 'entry.ts'), sourceText);
    const program = createProtoProgram({
      currentDirectory: directory,
      rootNames: ['entry.ts'],
      compilerOptions: { paths: { '@proto.ui/core/authoring': [AUTHORING_DECLARATIONS] } },
    });
    const produced = produceComponentIR(program, {
      fileName: 'entry.ts',
      publicName: 'MetamorphicLedger',
    });
    assert.equal(produced.status, 'produced', `producer: ${JSON.stringify(produced.diagnostics)}`);
    assert.deepEqual(validateComponent(produced.component), [], 'IR validation');
    return produced.component;
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
}

const EMITTERS = Object.freeze({
  react: emitReact,
  vue3: emitVue3,
  vue2: emitVue2,
  'web-components': emitWebComponents,
});

function loadModule(sourceText, dependencies = {}) {
  const { outputText } = ts.transpileModule(sourceText, {
    compilerOptions: {
      target: ts.ScriptTarget.ES2022,
      module: ts.ModuleKind.CommonJS,
      esModuleInterop: true,
    },
  });
  const module = { exports: {} };
  new Function('require', 'module', 'exports', outputText)(
    (name) => (Object.hasOwn(dependencies, name) ? dependencies[name] : require(name)),
    module,
    module.exports
  );
  return module.exports;
}

function assertExport(target, Component, name, Vue, message) {
  if (target === 'react') {
    assert.equal(Component?.$$typeof, Symbol.for('react.forward_ref'), message);
    assert.deepEqual(Object.keys(Component).sort(), ['$$typeof', 'render'], message);
    assert.equal(typeof Component.render, 'function', message);
  } else if (target === 'vue3') {
    assert.equal(Object.getPrototypeOf(Component), Object.prototype, message);
    assert.deepEqual(Object.keys(Component).sort(), ['name', 'props', 'setup'], message);
    assert.equal(Component.name, name, message);
    assert.equal(typeof Component.setup, 'function', message);
  } else if (target === 'vue2') {
    assert.equal(typeof Component, 'function', message);
    assert.equal(Component.super, Vue, message);
  } else assert.equal(typeof Component, 'function', message);
}

let tagSeed = 0;
function loadComponent(target, generated) {
  const Vue = target === 'vue2' ? require('vue2') : target === 'vue3' ? require('vue') : undefined;
  const module = loadModule(generated, Vue ? { vue: Vue } : {});
  const Component = module.MetamorphicLedger;
  // The export's shape is per host: React exports a component with a handle through forwardRef
  // (default React floor), Vue 3 a defineComponent options object, Vue 2 and Web Components a
  // constructor.
  assertExport(
    target,
    Component,
    'MetamorphicLedger',
    Vue,
    `${target}: emitted MetamorphicLedger export`
  );
  let tag;
  if (target === 'web-components') {
    tag = `metamorphic-ledger-probe-${tagSeed++}`;
    window.customElements.define(tag, Component);
  }
  return { target, Vue, Component, tag };
}

async function mountLoaded(loaded) {
  const host = window.document.body.appendChild(window.document.createElement('main'));
  if (loaded.target === 'react') {
    const React = require('react');
    const { createRoot } = require('react-dom/client');
    const root = createRoot(host);
    const ref = React.createRef();
    await React.act(async () => {
      root.render(React.createElement(loaded.Component, { ref }));
    });
    await flush();
    return {
      handle: () => ref.current,
      text: () => host.textContent ?? '',
      act: async (fn) => {
        let result;
        await React.act(async () => {
          result = await fn();
          await flush();
        });
        return result;
      },
      dispose: async () => {
        await React.act(async () => {
          root.unmount();
        });
        host.remove();
      },
    };
  }
  if (loaded.target === 'vue3') {
    const Vue = loaded.Vue;
    const ref = Vue.ref();
    const app = Vue.createApp({ render: () => Vue.h(loaded.Component, { ref }) });
    app.mount(host);
    await Vue.nextTick();
    await flush();
    return {
      handle: () => ref.value,
      text: () => host.textContent ?? '',
      act: async (fn) => {
        const result = await fn();
        await Vue.nextTick();
        await flush();
        return result;
      },
      dispose: async () => {
        app.unmount();
        host.remove();
        await flush();
      },
    };
  }
  if (loaded.target === 'vue2') {
    const Vue = loaded.Vue;
    const vm = new Vue({ render: (h) => h(loaded.Component, { ref: 'probe' }) }).$mount(
      host.appendChild(window.document.createElement('div'))
    );
    await Vue.nextTick();
    await flush();
    return {
      handle: () => vm.$refs.probe.handle,
      text: () => vm.$el.textContent ?? '',
      act: async (fn) => {
        const result = await fn();
        await Vue.nextTick();
        await flush();
        return result;
      },
      dispose: async () => {
        vm.$destroy();
        host.remove();
        await flush();
      },
    };
  }
  const element = window.document.createElement(loaded.tag);
  host.append(element);
  await flush();
  return {
    handle: () => element,
    text: () => (element.shadowRoot ?? element).textContent ?? '',
    act: async (fn) => {
      const result = await fn();
      await flush();
      return result;
    },
    dispose: async () => {
      element.remove();
      host.remove();
      await flush();
    },
  };
}

function mountReference(ir) {
  const root = lowerReference(ir)();
  return {
    handle: () => root.handle,
    text: () => root.text,
    act: async (fn) => fn(),
    dispose: async () => root.dispose(),
  };
}

function snapshotFrom(handle) {
  return {
    left: handle.left,
    right: handle.right,
    tick: handle.tick,
    label: handle.label,
    caption: handle.caption,
  };
}

function snapshotMismatches(unit, state, label) {
  const expected = expectedSnapshot(state);
  const actual = snapshotFrom(unit.handle());
  const mismatches = [];
  for (const field of SNAPSHOT_FIELDS)
    if (!Object.is(actual[field], expected[field]))
      mismatches.push({ label, field, actual: actual[field], expected: expected[field] });
  const text = unit.text();
  if (text !== expected.caption)
    mismatches.push({ label, field: 'text', actual: text, expected: expected.caption });
  return mismatches;
}

async function traceMismatches(unit, trace) {
  const mismatches = snapshotMismatches(unit, INITIAL_STATE, 'initial');
  let state = INITIAL_STATE;
  for (let index = 0; index < trace.length; index += 1) {
    const op = trace[index];
    const label = `${op.label} @${index}`;
    const receipt = await unit.act(() => unit.handle()[op.target](...op.args));
    if (!receipt || receipt.status !== 'committed')
      mismatches.push({
        label,
        field: 'receipt',
        actual: receipt,
        expected: { status: 'committed' },
      });
    state = transition(state, op);
    mismatches.push(...snapshotMismatches(unit, state, label));
  }
  return mismatches;
}

async function verifyUnit(unit, label) {
  assert.deepEqual(
    snapshotMismatches(unit, INITIAL_STATE, `${label} initial`),
    [],
    `${label}: initial state`
  );
  for (let index = 0; index < TRACES.length; index += 1) {
    const trace = TRACES[index];
    const reset = await unit.act(() => unit.handle().reset());
    assert.deepEqual(reset, { status: 'committed' }, `${label} trace ${index}: reset receipt`);
    assert.deepEqual(
      snapshotMismatches(unit, INITIAL_STATE, `${label} trace ${index} reset`),
      [],
      `${label} trace ${index}: reset state`
    );
    const mismatches = await traceMismatches(unit, trace);
    assert.deepEqual(
      mismatches,
      [],
      `${label} trace ${index} [${trace.map((op) => op.key).join(',')}]: ${JSON.stringify(mismatches)}`
    );
  }
}

function traceKey(trace) {
  return trace.map((op) => op.key).join('>');
}

async function minimizeTrace(trace, fails) {
  if (!(await fails(trace))) throw new Error('minimizeTrace requires a failing input trace');
  const reduction = [];
  let current = [...trace];
  let changed = true;
  while (changed) {
    changed = false;
    for (let index = 0; index < current.length; index += 1) {
      const candidate = [...current.slice(0, index), ...current.slice(index + 1)];
      if (await fails(candidate)) {
        reduction.push({ removed: current[index], trace: candidate });
        current = candidate;
        changed = true;
        break;
      }
    }
  }
  return { trace: current, reduction };
}

const EVEN_LITERAL = JSON.stringify('|even');
const EQUIVALENT_REPLACEMENT = `(${JSON.stringify('|ev')} + ${JSON.stringify('en')})`;
const BROKEN_REPLACEMENT = JSON.stringify('|MUT');

function mutateGenerated(generated, replacement, label) {
  assert.ok(
    generated.includes(EVEN_LITERAL),
    `${label}: generated module must contain ${EVEN_LITERAL}`
  );
  const mutated = generated.replaceAll(EVEN_LITERAL, replacement);
  assert.notEqual(mutated, generated, `${label}: mutation must change generated text`);
  return mutated;
}

test('equivalent authored transforms match the reference and every generated target', async (t) => {
  const compiled = new Map();
  for (const variant of VARIANTS) {
    const ir = await compile(variant.source);
    compiled.set(variant.name, ir);
    if (variant.name === 'baseline') continue;
    assert.notEqual(variant.source, BASE_SOURCE, `${variant.name}: source must change`);
    assert.notEqual(
      JSON.stringify(structural(ir)),
      JSON.stringify(structural(compiled.get('baseline'))),
      `${variant.name}: stripped IR must change`
    );
  }

  for (const variant of VARIANTS) {
    await t.test(`reference ${variant.name}`, async () => {
      const unit = mountReference(compiled.get(variant.name));
      try {
        await verifyUnit(unit, `reference ${variant.name}`);
      } finally {
        await unit.dispose();
      }
    });
  }

  for (const [target, emit] of Object.entries(EMITTERS)) {
    await t.test(`target ${target}`, async () => {
      for (const variant of VARIANTS) {
        const generated = emit(compiled.get(variant.name));
        assert.equal(typeof generated, 'string');
        const unit = await mountLoaded(loadComponent(target, generated));
        try {
          await verifyUnit(unit, `${target} ${variant.name}`);
        } finally {
          await unit.dispose();
        }
      }
    });
  }
});

test('an inequivalent authored branch swap is rejected on the reference and every target', async () => {
  const ir = await compile(authoredSource({ swapBranchesOnly: true }));
  const trace = [OP.a, OP.b, OP.c];

  const reference = mountReference(ir);
  try {
    const mismatches = await traceMismatches(reference, trace);
    assert.ok(mismatches.length > 0, 'reference must reject the swapped branches');
    assert.ok(
      mismatches.some((item) => item.field === 'caption' || item.field === 'text'),
      'reference mismatch must affect the visible caption'
    );
  } finally {
    await reference.dispose();
  }

  for (const [target, emit] of Object.entries(EMITTERS)) {
    const unit = await mountLoaded(loadComponent(target, emit(ir)));
    try {
      const mismatches = await traceMismatches(unit, trace);
      assert.ok(mismatches.length > 0, `${target}: must reject the swapped branches`);
      assert.ok(
        mismatches.some((item) => item.field === 'caption' || item.field === 'text'),
        `${target}: mismatch must affect the visible caption`
      );
    } finally {
      await unit.dispose();
    }
  }
});

test('generated-only mutations separate equivalent and inequivalent artifacts on every target', async () => {
  const ir = await compile(BASE_SOURCE);
  const probeTrace = [OP.b, OP.a, OP.c, OP.reset, OP.d];

  for (const [target, emit] of Object.entries(EMITTERS)) {
    const generated = emit(ir);
    const equivalent = mutateGenerated(
      generated,
      EQUIVALENT_REPLACEMENT,
      `${target} equivalent mutation`
    );
    const equivalentUnit = await mountLoaded(loadComponent(target, equivalent));
    try {
      await verifyUnit(equivalentUnit, `${target} equivalent mutation`);
    } finally {
      await equivalentUnit.dispose();
    }

    const broken = mutateGenerated(generated, BROKEN_REPLACEMENT, `${target} broken mutation`);
    const brokenUnit = await mountLoaded(loadComponent(target, broken));
    try {
      const mismatches = await traceMismatches(brokenUnit, probeTrace);
      assert.ok(mismatches.length > 0, `${target}: broken generated mutation must be detected`);
      assert.ok(
        mismatches.some((item) => item.field === 'caption' || item.field === 'text'),
        `${target}: broken mutation must be consumer-visible`
      );
    } finally {
      await brokenUnit.dispose();
    }
  }
});

test('a deterministic minimizer shrinks a generated-target failure to a 1-minimal trace', async () => {
  const ir = await compile(BASE_SOURCE);
  const target = 'vue3';
  const broken = mutateGenerated(EMITTERS[target](ir), BROKEN_REPLACEMENT, `${target} minimizer`);
  const brokenComponent = loadComponent(target, broken);
  const cleanComponent = loadComponent(target, EMITTERS[target](ir));
  const failing = [OP.a, OP.c, OP.b, OP.reset, OP.a, OP.d];

  const makeFails = (component) => {
    const cache = new Map();
    return async (trace) => {
      const key = traceKey(trace);
      if (!cache.has(key)) {
        const unit = await mountLoaded(component);
        try {
          cache.set(key, (await traceMismatches(unit, trace)).length > 0);
        } finally {
          await unit.dispose();
        }
      }
      return cache.get(key);
    };
  };

  const runs = [];
  let firstFails;
  for (let attempt = 0; attempt < 2; attempt += 1) {
    const fails = makeFails(brokenComponent);
    if (attempt === 0) firstFails = fails;
    assert.equal(await fails([]), false, 'empty trace must not fail before minimization');
    assert.equal(await fails(failing), true, 'selected input trace must fail');
    runs.push(await minimizeTrace(failing, fails));
  }

  const [first, second] = runs;
  assert.deepEqual(second, first, 'minimizer must be deterministic');
  assert.deepEqual(
    first.trace.map((op) => op.key),
    ['c', 'a'],
    'deterministic deletion order must preserve the minimal two-step even transition'
  );
  assert.ok(first.reduction.length > 0, 'reduction trajectory must be recorded');
  assert.ok(first.trace.length < failing.length, 'minimizer must shrink the original trace');
  assert.equal(await firstFails(first.trace), true, 'minimized trace must still fail');
  for (const step of first.reduction)
    assert.equal(await firstFails(step.trace), true, 'each reduction step must preserve failure');
  for (let index = 0; index < first.trace.length; index += 1) {
    const without = [...first.trace.slice(0, index), ...first.trace.slice(index + 1)];
    assert.equal(
      await firstFails(without),
      false,
      `minimized trace must be 1-minimal (removing index ${index})`
    );
  }
  const positions = failing.map((op) => op.key);
  let cursor = 0;
  for (const op of first.trace) {
    const found = positions.indexOf(op.key, cursor);
    assert.ok(found >= 0, 'minimized trace must be an ordered subsequence of the input');
    cursor = found + 1;
  }

  await assert.rejects(
    () =>
      minimizeTrace(failing, async (trace) => {
        const unit = await mountLoaded(cleanComponent);
        try {
          return (await traceMismatches(unit, trace)).length > 0;
        } finally {
          await unit.dispose();
        }
      }),
    /requires a failing input trace/
  );
});
