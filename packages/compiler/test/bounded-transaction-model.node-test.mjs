// Bounded small-model check of authored transaction, derived-view and owner semantics.
//
// The independent model below is a finite deterministic transition system over one
// component with three state fields (a, b, log). `step` branches on committed state and
// writes later fields from earlier staged writes; `probe` overwrites `a` before reading it
// back in the same transaction; `reset` returns to the initial state without remounting.
// Expected exposed states, derived parity/summary and rendered text come only from this
// model, never from compiler IR or an emitter.
//
// Exact bounds:
//  - alphabet: step(-1), step(0), step(1), probe(1)
//  - every sequence of length 0..3 (1 + 4 + 16 + 64 = 85 traces) runs against the
//    independent reference lowering, each in a fresh owner.
//  - every one of those 85 traces also runs on the generated React, Vue 3, Vue 2 and Web
//    Components modules. A persistent target instance executes `reset` before each trace
//    and asserts the reset receipt and initial state before replaying the trace.
//  - two simultaneously mounted owners on each target alternate two longer traces that
//    reach every action branch, checking owner isolation after every single action.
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

const SOURCE = `import { definePrototype } from '@proto.ui/core/authoring';

// The bounded alphabet reaches only integer values from -8 through 8. Proto rejects
// implicit number-to-text coercion, so keep this finite model conversion explicit.
function boundedNumberText(value: number): string {
  if (value === -8) return '-8';
  if (value === -7) return '-7';
  if (value === -6) return '-6';
  if (value === -5) return '-5';
  if (value === -4) return '-4';
  if (value === -3) return '-3';
  if (value === -2) return '-2';
  if (value === -1) return '-1';
  if (value === 0) return '0';
  if (value === 1) return '1';
  if (value === 2) return '2';
  if (value === 3) return '3';
  if (value === 4) return '4';
  if (value === 5) return '5';
  if (value === 6) return '6';
  if (value === 7) return '7';
  if (value === 8) return '8';
  return 'unreachable';
}

export default definePrototype({
  name: 'bounded-ledger',
  setup(def) {
    const a = def.state.define<number>('a', { initialize: () => 0 });
    const b = def.state.define<number>('b', { initialize: () => 0 });
    const log = def.state.define<string>('log', { initialize: () => '' });
    const parity = def.derive('parity', read =>
      (read.get(a) + read.get(b)) % 2 === 0 ? 'even' : 'odd'
    );
    const summary = def.derive('summary', read =>
      read.get(parity) +
      ':' +
      boundedNumberText(read.get(a)) +
      ':' +
      boundedNumberText(read.get(b)) +
      ':' +
      read.get(log)
    );
    const reset = def.action('reset', run => {
      run.set(a, 0);
      run.set(b, 0);
      run.set(log, '');
    });
    const step = def.action('step', (run, delta: number) => {
      const aNow = run.get(a);
      const bNow = run.get(b);
      if (delta === 0) {
        run.set(a, aNow);
        run.set(b, bNow);
        run.set(log, run.get(log) + '0');
      } else if ((aNow + bNow + delta) % 2 === 0) {
        run.set(a, aNow + delta);
        run.set(b, run.get(a) * 2);
        run.set(log, run.get(log) + 'A');
      } else if (aNow > delta) {
        run.set(b, bNow + delta);
        run.set(a, run.get(b) - aNow);
        run.set(log, run.get(log) + 'B');
      } else {
        run.set(log, run.get(log) + 'C');
        run.set(b, bNow - delta);
        run.set(a, run.get(b) + run.get(a));
      }
    });
    const probe = def.action('probe', (run, seed: number) => {
      const oldA = run.get(a);
      run.set(a, seed);
      run.set(b, run.get(a) + run.get(b));
      run.set(a, run.get(b) + oldA);
      run.set(log, run.get(log) + 'P');
    });
    def.expose.state('a', a);
    def.expose.state('b', b);
    def.expose.state('log', log);
    def.expose.state('parity', parity);
    def.expose.state('summary', summary);
    def.expose.action('reset', reset);
    def.expose.action('step', step);
    def.expose.action('probe', probe);
    return view => view.el('span', {}, [view.get(summary)]);
  },
});
`;

const INITIAL_STATE = Object.freeze({ a: 0, b: 0, log: '' });

const ALPHABET = Object.freeze([
  Object.freeze({ target: 'step', args: Object.freeze([-1]), label: 'step(-1)' }),
  Object.freeze({ target: 'step', args: Object.freeze([0]), label: 'step(0)' }),
  Object.freeze({ target: 'step', args: Object.freeze([1]), label: 'step(1)' }),
  Object.freeze({ target: 'probe', args: Object.freeze([1]), label: 'probe(1)' }),
]);

// Independent transition model. Reads committed fields, evaluates each branch, and stages
// the exact writes the authored component requests, including read-your-writes ordering.
function transition(state, op) {
  let { a, b, log } = state;
  if (op.target === 'probe') {
    const seed = op.args[0];
    const oldA = a;
    const stagedA = seed;
    const stagedB = stagedA + b;
    return { a: stagedB + oldA, b: stagedB, log: log + 'P' };
  }
  const delta = op.args[0];
  const aNow = a;
  const bNow = b;
  if (delta === 0) {
    a = aNow;
    b = bNow;
    log = log + '0';
  } else if ((aNow + bNow + delta) % 2 === 0) {
    a = aNow + delta;
    b = a * 2;
    log = log + 'A';
  } else if (aNow > delta) {
    b = bNow + delta;
    a = b - aNow;
    log = log + 'B';
  } else {
    log = log + 'C';
    b = bNow - delta;
    a = b + aNow;
  }
  return { a, b, log };
}

function expectedSnapshot(state) {
  const parity = (state.a + state.b) % 2 === 0 ? 'even' : 'odd';
  return {
    a: state.a,
    b: state.b,
    log: state.log,
    parity,
    summary: `${parity}:${state.a}:${state.b}:${state.log}`,
  };
}

function readSnapshot(handle) {
  return {
    a: handle.a,
    b: handle.b,
    log: handle.log,
    parity: handle.parity,
    summary: handle.summary,
  };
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

function assertState(unit, state, label) {
  const expected = expectedSnapshot(state);
  assert.deepEqual(readSnapshot(unit.handle()), expected, `${label}: exposed state`);
  assert.equal(unit.text(), expected.summary, `${label}: rendered summary`);
}

async function applyAction(unit, op, label) {
  const receipt = await unit.act(() => unit.handle()[op.target](...op.args));
  assert.deepEqual(receipt, { status: 'committed' }, `${label} ${op.label}: receipt`);
}

async function compileFixture(t) {
  const directory = await mkdtemp(path.join(tmpdir(), 'proto-bounded-ledger-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const fileName = 'ledger.proto.ts';
  await writeFile(path.join(directory, fileName), SOURCE);
  const program = createProtoProgram({
    currentDirectory: directory,
    rootNames: [fileName],
    compilerOptions: { paths: { '@proto.ui/core/authoring': [AUTHORING_DECLARATIONS] } },
  });
  const produced = produceComponentIR(program, { fileName, publicName: 'BoundedLedger' });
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

function createLoader() {
  const loaded = new Map();
  let tagIndex = 0;
  return function loadTarget(target, ir) {
    if (loaded.has(target)) return loaded.get(target);
    const generated = EMITTERS[target](ir);
    const Vue =
      target === 'vue2' ? require('vue2') : target === 'vue3' ? require('vue') : undefined;
    const module = loadModule(generated, Vue ? { vue: Vue } : {});
    const Component = module.BoundedLedger;
    if (target === 'vue3') {
      assert.equal(typeof Component, 'object', `${target}: emitted BoundedLedger export`);
    } else if (target === 'react') {
      assert.ok(
        Component !== null && (typeof Component === 'function' || typeof Component === 'object'),
        `${target}: emitted BoundedLedger export`
      );
    } else {
      assert.equal(typeof Component, 'function', `${target}: emitted BoundedLedger export`);
    }
    let tag;
    if (target === 'web-components') {
      tag = `bounded-ledger-probe-${tagIndex++}`;
      window.customElements.define(tag, Component);
    }
    const entry = { target, Vue, Component, tag };
    loaded.set(target, entry);
    return entry;
  };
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
      text: () => host.firstElementChild?.textContent ?? '',
      act: async (fn) => {
        let result;
        await React.act(async () => {
          result = await fn();
          await flush();
        });
        return result;
      },
      settle: async () => {
        await flush();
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
      text: () => host.firstElementChild?.textContent ?? '',
      act: async (fn) => {
        const result = await fn();
        await Vue.nextTick();
        await flush();
        return result;
      },
      settle: async () => {
        await Vue.nextTick();
        await flush();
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
      settle: async () => {
        await Vue.nextTick();
        await flush();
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
    settle: async () => {
      await flush();
    },
    dispose: async () => {
      element.remove();
      host.remove();
      await flush();
    },
  };
}

const [STEP_NEG_ONE, STEP_ZERO, STEP_ONE, PROBE_ONE] = ALPHABET;

const OWNER_TRACES = Object.freeze([
  Object.freeze([STEP_NEG_ONE, PROBE_ONE, STEP_ONE, STEP_ZERO, STEP_NEG_ONE, STEP_ONE]),
  Object.freeze([PROBE_ONE, STEP_ONE, STEP_NEG_ONE, STEP_ZERO, STEP_NEG_ONE]),
]);

test('bounded transaction and owner model matches the reference and every web target', async (t) => {
  const ir = await compileFixture(t);
  const traces = allSequences(ALPHABET, 3);
  assert.equal(traces.length, 85);

  await t.test(
    'exhaustive length <= 3 traces match the independent model on the reference lowering',
    () => {
      for (let index = 0; index < traces.length; index += 1) {
        const trace = traces[index];
        const label = traceLabel(index, trace);
        const root = lowerReference(ir)();
        try {
          const unit = { handle: () => root.handle, text: () => root.text };
          assertState(unit, INITIAL_STATE, `${label}: initial`);
          let state = INITIAL_STATE;
          for (const op of trace) {
            const receipt = root.handle[op.target](...op.args);
            assert.deepEqual(receipt, { status: 'committed' }, `${label} ${op.label}: receipt`);
            state = transition(state, op);
            assertState(unit, state, `${label} ${op.label}`);
          }
        } finally {
          root.dispose();
        }
      }
    }
  );

  const loadTarget = createLoader();

  await t.test(
    'exhaustive length <= 3 traces match the independent model on every generated target',
    async (t) => {
      for (const target of Object.keys(EMITTERS)) {
        await t.test(target, async () => {
          const unit = await mountLoaded(loadTarget(target, ir));
          try {
            await unit.settle();
            assertState(unit, INITIAL_STATE, `${target}: mounted initial`);
            for (let index = 0; index < traces.length; index += 1) {
              const trace = traces[index];
              const label = `${target} ${traceLabel(index, trace)}`;
              const resetReceipt = await unit.act(() => unit.handle().reset());
              assert.deepEqual(resetReceipt, { status: 'committed' }, `${label}: reset receipt`);
              assertState(unit, INITIAL_STATE, `${label}: reset state`);
              let state = INITIAL_STATE;
              for (const op of trace) {
                await applyAction(unit, op, label);
                state = transition(state, op);
                assertState(unit, state, `${label} ${op.label}`);
              }
            }
          } finally {
            await unit.dispose();
          }
        });
      }
    }
  );

  await t.test(
    'two interleaved owners stay isolated across branch-complete traces on every target',
    async (t) => {
      for (const target of Object.keys(EMITTERS)) {
        await t.test(target, async () => {
          const loaded = loadTarget(target, ir);
          const first = await mountLoaded(loaded);
          const second = await mountLoaded(loaded);
          try {
            await first.settle();
            await second.settle();
            let firstState = INITIAL_STATE;
            let secondState = INITIAL_STATE;
            assertState(first, firstState, `${target} owner A: initial`);
            assertState(second, secondState, `${target} owner B: initial`);
            const [firstTrace, secondTrace] = OWNER_TRACES;
            const length = Math.max(firstTrace.length, secondTrace.length);
            for (let index = 0; index < length; index += 1) {
              if (index < firstTrace.length) {
                const op = firstTrace[index];
                await applyAction(first, op, `${target} owner A action ${index}`);
                firstState = transition(firstState, op);
                assertState(first, firstState, `${target} owner A action ${index}`);
                assertState(second, secondState, `${target} owner B after A action ${index}`);
              }
              if (index < secondTrace.length) {
                const op = secondTrace[index];
                await applyAction(second, op, `${target} owner B action ${index}`);
                secondState = transition(secondState, op);
                assertState(second, secondState, `${target} owner B action ${index}`);
                assertState(first, firstState, `${target} owner A after B action ${index}`);
              }
            }
          } finally {
            await first.dispose();
            await second.dispose();
          }
        });
      }
    }
  );
});
