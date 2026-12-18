// Bounded small-model check of derived values and observer publication.
//
// The independent model below is a finite transition system over one component with
// three state fields (x, y, log), derived sum = x + y and derived display = sum/log.
// Four observers watch x, y, the pair [x, y], and the derived sum; each observer action
// appends its own marker to log, so observer order, equality gating, and coalescing are
// visible in one exposed string. Every observer writes only log, which no observer
// watches, so observer publication is acyclic.
//
// Properties checked against the independent model:
//  - writes publish atomically and observers compare each watched value across the commit;
//  - writes that leave a watched value equal (including read-your-writes double writes
//    whose net result is unchanged) do not wake that observer;
//  - one observer watching several values wakes once per commit;
//  - a derived observer wakes on its derived value, so x+1/y-1 suppresses the sum wake;
//  - changed observer actions run in declaration order and update the exposed log/render.
//
// Exact bounds:
//  - alphabet: incX(), incY(), trade() (x+1, y-1), bounceX() (x+2 then read-your-writes -2)
//  - every sequence of length 0..3 (1 + 4 + 16 + 64 = 85 traces) runs against the
//    independent reference lowering and every generated web target (React, Vue 3, Vue 2,
//    Web Components under happy-dom).
//  - a persistent target instance resets twice before each trace; the second reset has no
//    watched change and must expose the exact initial snapshot.
//  - negative controls: an ungated model is rejected on a net-zero write, and an authored
//    program with misordered observer declarations is rejected on the reference and every
//    generated target by the same assertion helper.
//
// Limits: this is a bounded subset check over one component and short traces. It does not
// establish arbitrary-program soundness, host input/task scheduling, or GC/lifetime safety.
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

function authoredSource({ swapObserverOrder = false } = {}) {
  const pairObserver = '    def.observe([x, y], onPair);';
  const sumObserver = '    def.observe(sum, onSum);';
  return `import { definePrototype } from '@proto.ui/core/authoring';

export default definePrototype({
  name: 'observer-ledger',
  setup(def) {
    const x = def.state.define<number>('x', { initialize: () => 0 });
    const y = def.state.define<number>('y', { initialize: () => 0 });
    const log = def.state.define<string>('log', { initialize: () => '' });
    const sum = def.derive('sum', read => read.get(x) + read.get(y));
    // The bounded traces keep every numeric value in [-3, 3], so this explicit
    // scalar mapping preserves the log format without implicit coercion.
    const numberText = (value: number): string =>
      value === -3
        ? '-3'
        : value === -2
          ? '-2'
          : value === -1
            ? '-1'
            : value === 0
              ? '0'
              : value === 1
                ? '1'
                : value === 2
                  ? '2'
                  : '3';
    const display = def.derive('display', read => numberText(read.get(sum)) + '/' + read.get(log));
    const onX = def.action('onX', run => {
      run.set(log, run.get(log) + 'x' + numberText(run.get(x)) + ';');
    });
    const onY = def.action('onY', run => {
      run.set(log, run.get(log) + 'y' + numberText(run.get(y)) + ';');
    });
    const onPair = def.action('onPair', run => {
      run.set(log, run.get(log) + 'p' + numberText(run.get(x)) + ',' + numberText(run.get(y)) + ';');
    });
    const onSum = def.action('onSum', run => {
      run.set(log, run.get(log) + 's' + numberText(run.get(sum)) + ';');
    });
    def.observe(x, onX);
    def.observe(y, onY);
${swapObserverOrder ? `${sumObserver}\n${pairObserver}` : `${pairObserver}\n${sumObserver}`}
    const incX = def.action('incX', run => {
      run.set(x, run.get(x) + 1);
    });
    const incY = def.action('incY', run => {
      run.set(y, run.get(y) + 1);
    });
    const trade = def.action('trade', run => {
      run.set(x, run.get(x) + 1);
      run.set(y, run.get(y) - 1);
    });
    const bounceX = def.action('bounceX', run => {
      const start = run.get(x);
      run.set(x, start + 2);
      run.set(x, run.get(x) - 2);
    });
    const reset = def.action('reset', run => {
      run.set(x, 0);
      run.set(y, 0);
      run.set(log, '');
    });
    def.expose.state('x', x);
    def.expose.state('y', y);
    def.expose.state('sum', sum);
    def.expose.state('log', log);
    def.expose.action('incX', incX);
    def.expose.action('incY', incY);
    def.expose.action('trade', trade);
    def.expose.action('bounceX', bounceX);
    def.expose.action('reset', reset);
    return view => view.el('span', {}, [view.get(display)]);
  },
});
`;
}

const INITIAL_STATE = Object.freeze({ x: 0, y: 0, log: '' });

const ALPHABET = Object.freeze([
  Object.freeze({ key: 'incX', target: 'incX', args: Object.freeze([]), label: 'incX()' }),
  Object.freeze({ key: 'incY', target: 'incY', args: Object.freeze([]), label: 'incY()' }),
  Object.freeze({ key: 'trade', target: 'trade', args: Object.freeze([]), label: 'trade()' }),
  Object.freeze({
    key: 'bounceX',
    target: 'bounceX',
    args: Object.freeze([]),
    label: 'bounceX()',
  }),
]);

// Independent transition model. Reads the committed state, evaluates the action's writes,
// then compares each observer's watched value against the pre-commit value in declaration
// order. Observer actions append to log in the same order.
function transition(state, op) {
  const beforeX = state.x;
  const beforeY = state.y;
  let x = state.x;
  let y = state.y;
  let log = state.log;
  if (op.key === 'incX') {
    x = x + 1;
  } else if (op.key === 'incY') {
    y = y + 1;
  } else if (op.key === 'trade') {
    x = x + 1;
    y = y - 1;
  } else if (op.key === 'bounceX') {
    // start + 2 then (start + 2) - 2 commits the original value.
  } else {
    throw new Error(`unknown operation ${op.key}`);
  }
  if (x !== beforeX) log += `x${x};`;
  if (y !== beforeY) log += `y${y};`;
  if (x !== beforeX || y !== beforeY) log += `p${x},${y};`;
  if (x + y !== beforeX + beforeY) log += `s${x + y};`;
  return Object.freeze({ x, y, log });
}

// Negative-control model: ignores equality gating and wakes every observer on every action.
function ungatedTransition(state, op) {
  const committed = transition(state, op);
  const sum = committed.x + committed.y;
  return Object.freeze({
    x: committed.x,
    y: committed.y,
    log: committed.log + `x${committed.x};y${committed.y};p${committed.x},${committed.y};s${sum};`,
  });
}

const SNAPSHOT_FIELDS = Object.freeze(['x', 'y', 'sum', 'log', 'text']);

function expectedSnapshot(state) {
  const sum = state.x + state.y;
  return {
    x: state.x,
    y: state.y,
    sum,
    log: state.log,
    text: `${sum}/${state.log}`,
  };
}

function actualSnapshot(unit) {
  const handle = unit.handle();
  return {
    x: handle.x,
    y: handle.y,
    sum: handle.sum,
    log: handle.log,
    text: unit.text(),
  };
}

function snapshotMismatches(actual, expected, label) {
  const mismatches = [];
  for (const field of SNAPSHOT_FIELDS) {
    if (!Object.is(actual[field], expected[field])) {
      mismatches.push({ label, field, actual: actual[field], expected: expected[field] });
    }
  }
  return mismatches;
}

function allSequences(alphabet, maxLength) {
  const traces = [];
  const visit = (prefix) => {
    traces.push(prefix);
    if (prefix.length === maxLength) return;
    for (const op of alphabet) visit([...prefix, op]);
  };
  visit([]);
  return traces;
}

function traceLabel(index, trace) {
  return `trace ${index} [${trace.map((op) => op.label).join(', ')}]`;
}

async function compileSource(t, source, publicName) {
  const directory = await mkdtemp(path.join(tmpdir(), 'proto-observer-model-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const fileName = 'observer-ledger.proto.ts';
  await writeFile(path.join(directory, fileName), source);
  const program = createProtoProgram({
    currentDirectory: directory,
    rootNames: [fileName],
    compilerOptions: { paths: { '@proto.ui/core/authoring': [AUTHORING_DECLARATIONS] } },
  });
  const produced = produceComponentIR(program, { fileName, publicName });
  assert.equal(produced.status, 'produced', JSON.stringify(produced.diagnostics));
  assert.deepEqual(validateComponent(produced.component), []);
  return produced.component;
}

function loadModule(sourceText, dependencies) {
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

const EMITTERS = {
  react: emitReact,
  vue3: emitVue3,
  vue2: emitVue2,
  'web-components': emitWebComponents,
};

const EXTENSIONS = {
  react: '.tsx',
  vue3: '.ts',
  vue2: '.ts',
  'web-components': '.ts',
};

function assertSourceParses(label, target, source) {
  const extension = EXTENSIONS[target];
  const file = ts.createSourceFile(
    `observer-ledger-${target}${extension}`,
    source,
    ts.ScriptTarget.ES2022,
    true,
    extension === '.tsx' ? ts.ScriptKind.TSX : ts.ScriptKind.TS
  );
  assert.deepEqual(file.parseDiagnostics, [], `${label}: ${target} emitted invalid TypeScript`);
}

let tagIndex = 0;

function loadComponent(target, generated, publicName) {
  const Vue = target === 'vue2' ? require('vue2') : target === 'vue3' ? require('vue') : undefined;
  const module = loadModule(generated, Vue ? { vue: Vue } : {});
  const Component = module[publicName];
  assert.notEqual(Component, null, `${target}: emitted ${publicName} export`);
  const expectedType = target === 'react' || target === 'vue3' ? 'object' : 'function';
  assert.equal(typeof Component, expectedType, `${target}: emitted ${publicName} export`);
  let tag;
  if (target === 'web-components') {
    tag = `observer-ledger-probe-${tagIndex++}`;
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
        await React.act(() => root.unmount());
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
    const mountPoint = window.document.createElement('div');
    host.append(mountPoint);
    const vm = new Vue({
      render: (h) => h(loaded.Component, { ref: 'probe' }),
    }).$mount(mountPoint);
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

async function traceMismatches(unit, trace, prefix = '') {
  let state = INITIAL_STATE;
  const mismatches = snapshotMismatches(
    actualSnapshot(unit),
    expectedSnapshot(state),
    prefix ? `${prefix} initial` : 'initial'
  );
  for (let index = 0; index < trace.length; index += 1) {
    const op = trace[index];
    const label = prefix ? `${prefix} ${op.label} @${index}` : `${op.label} @${index}`;
    const receipt = await unit.act(() => unit.handle()[op.target](...op.args));
    if (!receipt || receipt.status !== 'committed') {
      mismatches.push({
        label,
        field: 'receipt',
        actual: receipt,
        expected: { status: 'committed' },
      });
    }
    state = transition(state, op);
    mismatches.push(...snapshotMismatches(actualSnapshot(unit), expectedSnapshot(state), label));
  }
  return mismatches;
}

async function resetToInitial(unit, label) {
  for (const pass of ['first', 'second']) {
    const receipt = await unit.act(() => unit.handle().reset());
    assert.deepEqual(receipt, { status: 'committed' }, `${label}: ${pass} reset receipt`);
  }
  assert.deepEqual(
    snapshotMismatches(actualSnapshot(unit), expectedSnapshot(INITIAL_STATE), `${label} reset`),
    [],
    `${label}: reset state`
  );
}

async function verifyReference(ir, label) {
  const traces = allSequences(ALPHABET, 3);
  assert.equal(traces.length, 85);
  for (let index = 0; index < traces.length; index += 1) {
    const trace = traces[index];
    const traceName = traceLabel(index, trace);
    const unit = mountReference(ir);
    try {
      const mismatches = await traceMismatches(unit, trace, label);
      assert.deepEqual(mismatches, [], `${label} ${traceName}: ${JSON.stringify(mismatches)}`);
    } finally {
      await unit.dispose();
    }
  }
}

async function verifyTarget(unit, label) {
  const traces = allSequences(ALPHABET, 3);
  assert.equal(traces.length, 85);
  assert.deepEqual(
    snapshotMismatches(actualSnapshot(unit), expectedSnapshot(INITIAL_STATE), `${label} initial`),
    [],
    `${label}: mounted initial state`
  );
  for (let index = 0; index < traces.length; index += 1) {
    const trace = traces[index];
    const traceName = traceLabel(index, trace);
    await resetToInitial(unit, `${label} ${traceName}`);
    const mismatches = await traceMismatches(unit, trace, label);
    assert.deepEqual(mismatches, [], `${label} ${traceName}: ${JSON.stringify(mismatches)}`);
  }
}

test('bounded derived and observer publication model matches the reference and every generated target', async (t) => {
  const ir = await compileSource(t, authoredSource(), 'ObserverLedger');

  for (const [target, emit] of Object.entries(EMITTERS)) {
    const generated = emit(ir);
    assert.equal(typeof generated, 'string', `${target}: emitted module`);
    assert.ok(generated.length > 0, `${target}: emitted module must not be empty`);
    assertSourceParses('baseline', target, generated);
  }

  await t.test('reference lowering', async () => {
    await verifyReference(ir, 'reference');
  });

  for (const [target, emit] of Object.entries(EMITTERS)) {
    await t.test(target, async () => {
      const unit = await mountLoaded(loadComponent(target, emit(ir), 'ObserverLedger'));
      try {
        await verifyTarget(unit, target);
      } finally {
        await unit.dispose();
      }
    });
  }
});

test('negative controls reject an ungated model and a misordered observer program', async (t) => {
  const bounce = ALPHABET.find((op) => op.key === 'bounceX');
  const gated = expectedSnapshot(transition(INITIAL_STATE, bounce));
  const ungated = expectedSnapshot(ungatedTransition(INITIAL_STATE, bounce));
  const modelMismatches = snapshotMismatches(ungated, gated, 'ungated model');
  assert.ok(modelMismatches.length > 0, 'ungated model must diverge on a net-zero write');
  assert.ok(
    modelMismatches.some((item) => item.field === 'log' || item.field === 'text'),
    'ungated model divergence must be observable'
  );

  const controlIr = await compileSource(
    t,
    authoredSource({ swapObserverOrder: true }),
    'ObserverLedgerOrderControl'
  );
  const trace = [ALPHABET.find((op) => op.key === 'incX')];

  const reference = mountReference(controlIr);
  try {
    const mismatches = await traceMismatches(reference, trace, 'control reference');
    assert.ok(mismatches.length > 0, 'reference must reject misordered observer declarations');
    assert.ok(
      mismatches.some((item) => item.field === 'log' || item.field === 'text'),
      'reference control mismatch must be observable'
    );
  } finally {
    await reference.dispose();
  }

  for (const [target, emit] of Object.entries(EMITTERS)) {
    await t.test(target, async () => {
      const generated = emit(controlIr);
      assertSourceParses('control', target, generated);
      const unit = await mountLoaded(
        loadComponent(target, generated, 'ObserverLedgerOrderControl')
      );
      try {
        const mismatches = await traceMismatches(unit, trace, `control ${target}`);
        assert.ok(mismatches.length > 0, `${target}: must reject misordered observer declarations`);
        assert.ok(
          mismatches.some((item) => item.field === 'log' || item.field === 'text'),
          `${target}: control mismatch must be observable`
        );
      } finally {
        await unit.dispose();
      }
    });
  }
});
