// C48: Multi-target differential execution harness.
//
// Executes the exact same authored source (compiled once to v6 IR) across:
//   1. Independent Expected Model (pure JS from AST spec — zero compiler/reference code)
//   2. Independent Reference Model (packages/compiler/test/reference/)
//   3. React Adapter (packages/adapters/react/src/index.ts, where supported)
//   4. Compiled React, Vue 3, Vue 2, and Web Components (real live execution in happy-dom)
//   5. Compiled GPUI (Rust) & Flutter (Dart) source emission (and fail-closed admission check)
//
// Records per-event raw traces including intermediate publications, receipts, external effects,
// pending async requests, and input preventDefault responses. Explicitly separates documented
// allowed host differences from real semantic bugs, and never lets two compiler outputs endorse
// each other without matching the independent expected & reference models.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import path from 'node:path';
import ts from 'typescript';
import { build } from 'esbuild';
import { Window } from 'happy-dom';
import * as coreAuthoring from '@proto.ui/core/authoring';
import * as coreInternal from '@proto.ui/core/internal';
import { AUTHORING_DECLARATIONS, createProtoProgram } from '../../../src/frontend.ts';
import { produceComponentIR } from '../../../src/producer.ts';
import { ComponentIRDiagnostic, validateComponent } from '../../../src/targets/validate.ts';
import { emitReact } from '../../../src/targets/react.ts';
import { emitVue3 } from '../../../src/targets/vue3.ts';
import { emitVue2 } from '../../../src/targets/vue2.ts';
import { emitWebComponents } from '../../../src/targets/web-components.ts';
import { emitGpui } from '../../../src/targets/gpui.ts';
import { emitFlutter } from '../../../src/targets/flutter.ts';
import { createReferenceDomain } from '../../reference/execute.mjs';
import { lowerReference } from '../../reference/lower.mjs';
import { externBindings as goldenExternBindings } from '../../golden/harness.mjs';
import { deepSame, formatCanonicalValue } from './prng.mjs';
import {
  augmentIrWithRollbackFail,
  createAsyncTasksOracle,
  createCompositionContextOracle,
  createValuesBranchesOracle,
  createViewInputOracle,
} from './ast-program-generator.mjs';

const require = createRequire(import.meta.url);
const repoRoot = path.resolve(import.meta.dirname, '../../../../..');
const compilerRoot = path.resolve(import.meta.dirname, '../../..');

export const WEB_EMITTERS = Object.freeze({
  react: emitReact,
  vue3: emitVue3,
  vue2: emitVue2,
  'web-components': emitWebComponents,
});

export const NATIVE_EMITTERS = Object.freeze({
  gpui: emitGpui,
  flutter: emitFlutter,
});

/** Explicitly documented allowed host differences (never semantic state/order/effect drift). */
export const ALLOWED_HOST_DIFFERENCES = Object.freeze({
  exportShape:
    'React emits forwardRef (at default React floor < 19.2), Vue 3 emits defineComponent object, Vue 2 emits Vue.extend constructor, Web Components emits HTMLElement subclass.',
  adapterHandleApi:
    'React Adapter exposes states as State objects ({ get() }) via ref.current.getExposes() and does not execute direct-IR-only `fail` nodes that have no TS authoring syntax.',
  webComponentsDomRoot:
    'Web Components may render inside shadowRoot or host light DOM; rendered text is read from (element.shadowRoot ?? element).textContent.',
  vue2ListenerBinding:
    'Vue 2 binds signal listeners via render data `on: { <event>: fn }` instead of `on<Event>` props.',
  nativeBackendAdmission:
    'GPUI and Flutter emit native Rust/Dart source for admitted programs or fail closed with ComponentIRDiagnostic(category: backend-missing) for explicitly unsupported capabilities.',
  referenceConstraintsBoundary:
    'packages/compiler/test/reference/lower.mjs models capture identity, live prop updates, valid writes, and emitted events, but does not enforce numeric state constraints; out-of-range constraint rollback is checked on all 4 compiled Web targets against the independent expected model.',
});

// --- Shared happy-dom environment ---

let sharedWindow = null;
let wcTagCounter = 0;

export function ensureHappyDom() {
  if (sharedWindow) return sharedWindow;
  const win = new Window({ url: 'http://localhost/' });
  for (const name of [
    'window',
    'document',
    'HTMLElement',
    'Element',
    'SVGElement',
    'Event',
    'EventTarget',
    'MouseEvent',
    'PointerEvent',
    'KeyboardEvent',
    'FocusEvent',
    'CustomEvent',
    'Node',
    'Text',
    'DocumentFragment',
    'customElements',
    'navigator',
    'MutationObserver',
    'getComputedStyle',
  ]) {
    Object.defineProperty(globalThis, name, {
      configurable: true,
      writable: true,
      value: name === 'window' ? win : win[name],
    });
  }
  globalThis.IS_REACT_ACT_ENVIRONMENT = true;
  sharedWindow = win;
  return win;
}

export function closeHappyDom() {
  if (sharedWindow) {
    sharedWindow.happyDOM.close();
    sharedWindow = null;
  }
}

export const flush = () => new Promise((resolve) => setImmediate(resolve));

// --- Compiler invocation (in-memory virtual entry via sourceOverrides) ---

let virtualFileSeq = 0;

export function compileAuthoredSource(sourceText, publicName, { allowFailure = false } = {}) {
  const entry = path.join(
    compilerRoot,
    `test/__stage5_virtual_${virtualFileSeq++}_${publicName}.proto.ts`
  );
  const program = createProtoProgram({
    rootNames: [entry],
    currentDirectory: repoRoot,
    compilerOptions: { paths: { '@proto.ui/core/authoring': [AUTHORING_DECLARATIONS] } },
    sourceOverrides: { [entry]: sourceText },
  });
  const produced = produceComponentIR(program, {
    fileName: entry,
    publicName,
    exportName: 'default',
  });
  if (allowFailure) return produced;
  assert.equal(
    produced.status,
    'produced',
    `produceComponentIR(${publicName}) failed: ${JSON.stringify(produced.diagnostics)}`
  );
  const reachableExterns = validateComponent(produced.component);
  assert.ok(
    Array.isArray(reachableExterns),
    `validateComponent(${publicName}) must return reachable extern list`
  );
  if (produced.component.externs.length === 0) {
    assert.deepEqual(
      reachableExterns,
      [],
      `validateComponent(${publicName}) returned unexpected externs: ${JSON.stringify(reachableExterns)}`
    );
  } else {
    for (const hit of reachableExterns) {
      assert.ok(
        produced.component.externs.some((decl) => decl.name === hit.extern.name),
        `validateComponent(${publicName}) reached undeclared extern ${hit.extern.name}`
      );
    }
  }
  return produced.component;
}

export function assertGeneratedTsParses(code, target, label) {
  const isTsx = target === 'react';
  const sf = ts.createSourceFile(
    `${label}.${isTsx ? 'tsx' : 'ts'}`,
    code,
    ts.ScriptTarget.ES2022,
    true,
    isTsx ? ts.ScriptKind.TSX : ts.ScriptKind.TS
  );
  assert.deepEqual(sf.parseDiagnostics, [], `${label} (${target}): emitted invalid TypeScript`);
}

/** Transpile emitted TypeScript module into CommonJS and evaluate in-memory. */
export function loadGeneratedModule(sourceText, dependencies = {}) {
  const { outputText } = ts.transpileModule(sourceText, {
    compilerOptions: {
      target: ts.ScriptTarget.ES2022,
      module: ts.ModuleKind.CommonJS,
      jsx: ts.JsxEmit.React,
      esModuleInterop: true,
    },
  });
  const mod = { exports: {} };
  new Function('require', 'module', 'exports', outputText)(
    (name) => (Object.hasOwn(dependencies, name) ? dependencies[name] : require(name)),
    mod,
    mod.exports
  );
  return mod.exports;
}

// --- React Adapter loader (cached in-memory via esbuild from workspace source) ---

let cachedCreateReactAdapter = null;

export async function loadCreateReactAdapter() {
  if (cachedCreateReactAdapter) return cachedCreateReactAdapter;
  const React = require('react');
  const result = await build({
    absWorkingDir: repoRoot,
    tsconfig: path.join(repoRoot, 'tsconfig.json'),
    entryPoints: [path.join(repoRoot, 'packages/adapters/react/src/index.ts')],
    bundle: true,
    write: false,
    format: 'cjs',
    platform: 'node',
    external: ['react', 'react-dom', '@proto.ui/core/authoring', '@proto.ui/core/internal'],
  });
  const mod = { exports: {} };
  const deps = {
    react: React,
    '@proto.ui/core/authoring': coreAuthoring,
    '@proto.ui/core/internal': coreInternal,
  };
  new Function('require', 'module', 'exports', result.outputFiles[0].text)(
    (name) => (Object.hasOwn(deps, name) ? deps[name] : require(name)),
    mod,
    mod.exports
  );
  cachedCreateReactAdapter = mod.exports.createReactAdapter;
  return cachedCreateReactAdapter;
}

export function loadAuthoredPrototype(sourceText) {
  const mod = loadGeneratedModule(sourceText, {
    '@proto.ui/core/authoring': coreAuthoring,
    '@proto.ui/core/internal': coreInternal,
  });
  return mod.default;
}

// --- Unified Web Target Mounting Helper ---

function capitalize(name) {
  return name.charAt(0).toUpperCase() + name.slice(1);
}

export async function mountWebTarget(
  target,
  generatedCode,
  exportName,
  { initialProps = {}, listeners = {}, extraDeps = {} } = {}
) {
  const win = ensureHappyDom();
  const Vue = target === 'vue2' ? require('vue2') : target === 'vue3' ? require('vue') : undefined;
  const deps = { ...extraDeps, ...(Vue ? { vue: Vue } : {}) };
  const exportsObj = loadGeneratedModule(generatedCode, deps);
  const Component = exportsObj[exportName];
  assert.ok(Component, `${target}: missing export ${exportName}`);

  const host = win.document.body.appendChild(win.document.createElement('main'));

  if (target === 'react') {
    const React = require('react');
    const { createRoot } = require('react-dom/client');
    const root = createRoot(host);
    const ref = React.createRef();
    let currentProps = { ...initialProps };
    const listenerProps = {};
    for (const [evName, fn] of Object.entries(listeners)) {
      listenerProps[`on${capitalize(evName)}`] = fn;
    }
    const render = async () => {
      await React.act(async () => {
        root.render(React.createElement(Component, { ref, ...currentProps, ...listenerProps }));
        await flush();
      });
    };
    await render();
    return {
      target,
      handle: () => ref.current,
      rootEl: () => host.firstElementChild,
      text: () => host.textContent ?? '',
      setProps: async (next) => {
        currentProps = { ...currentProps, ...next };
        await render();
      },
      act: async (fn) => {
        let out;
        await React.act(async () => {
          out = await fn();
          await flush();
          await flush();
        });
        return out;
      },
      dispose: async () => {
        await React.act(async () => {
          root.unmount();
          await flush();
        });
        host.remove();
        await flush();
      },
    };
  }

  if (target === 'vue3') {
    const ref = Vue.ref();
    const reactiveProps = Vue.reactive({ ...initialProps });
    const listenerProps = {};
    for (const [evName, fn] of Object.entries(listeners)) {
      listenerProps[`on${capitalize(evName)}`] = fn;
    }
    const app = Vue.createApp({
      render: () => Vue.h(Component, { ref, ...reactiveProps, ...listenerProps }),
    });
    app.mount(host);
    await Vue.nextTick();
    await flush();
    return {
      target,
      handle: () => ref.value,
      rootEl: () => host.firstElementChild,
      text: () => host.textContent ?? '',
      setProps: async (next) => {
        Object.assign(reactiveProps, next);
        await Vue.nextTick();
        await flush();
      },
      act: async (fn) => {
        const out = await fn();
        await Vue.nextTick();
        await flush();
        await flush();
        return out;
      },
      dispose: async () => {
        app.unmount();
        host.remove();
        await flush();
      },
    };
  }

  if (target === 'vue2') {
    const vm = new Vue({
      data() {
        return { p: { ...initialProps } };
      },
      render(h) {
        return h(Component, { ref: 'probe', props: this.p, on: listeners });
      },
    }).$mount(host.appendChild(win.document.createElement('div')));
    await Vue.nextTick();
    await flush();
    return {
      target,
      handle: () => vm.$refs.probe.handle,
      rootEl: () => vm.$el,
      text: () => vm.$el?.textContent ?? '',
      setProps: async (next) => {
        vm.p = { ...vm.p, ...next };
        await Vue.nextTick();
        await flush();
      },
      act: async (fn) => {
        const out = await fn();
        await Vue.nextTick();
        await flush();
        await flush();
        return out;
      },
      dispose: async () => {
        vm.$destroy();
        host.remove();
        await flush();
      },
    };
  }

  // Web Components: register any composed child HTMLElement exports before mounting root.
  for (const [key, exported] of Object.entries(exportsObj)) {
    if (key === exportName) continue;
    if (
      typeof exported === 'function' &&
      exported.prototype instanceof win.HTMLElement &&
      !win.customElements.getName?.(exported)
    ) {
      win.customElements.define(`pui-stage5-sub-${wcTagCounter++}`, exported);
    }
  }
  const tag = `pui-stage5-${wcTagCounter++}`;
  win.customElements.define(tag, Component);
  const el = win.document.createElement(tag);
  Object.assign(el, initialProps);
  for (const [evName, fn] of Object.entries(listeners)) {
    el.addEventListener(evName, (ev) => {
      fn(ev instanceof win.CustomEvent ? ev.detail : ev?.detail);
    });
  }
  host.append(el);
  await flush();
  return {
    target,
    handle: () => el,
    rootEl: () => (el.shadowRoot ?? el).firstElementChild ?? el,
    text: () => (el.shadowRoot ?? el).textContent ?? '',
    setProps: async (next) => {
      Object.assign(el, next);
      await flush();
    },
    act: async (fn) => {
      const out = await fn();
      await flush();
      await flush();
      return out;
    },
    dispose: async () => {
      el.remove();
      host.remove();
      await flush();
    },
  };
}

// --- Native (GPUI / Flutter) Emission Audit ---

export function auditNativeEmissions(ir, { externBindings = {} } = {}) {
  const results = {};
  for (const [target, emit] of Object.entries(NATIVE_EMITTERS)) {
    const resolved = externBindings[target] ?? goldenExternBindings(ir, target);
    const options = Object.keys(resolved).length > 0 ? { bindings: resolved } : {};
    try {
      const code = emit(ir, options);
      assert.equal(typeof code, 'string', `${target} emission must return string`);
      assert.ok(code.length > 0, `${target} emission must be non-empty`);
      results[target] = { status: 'emitted', bytes: code.length, code };
    } catch (err) {
      if (err instanceof ComponentIRDiagnostic && err.category === 'backend-missing') {
        results[target] = {
          status: 'fail-closed',
          code: err.code,
          category: err.category,
          message: err.message,
        };
      } else {
        throw err;
      }
    }
  }
  return results;
}

// --- Per-Event Trace Comparison ---

export function diffRawTraces(actualTrace, expectedTrace, label) {
  const diffs = [];
  if (actualTrace.length !== expectedTrace.length) {
    diffs.push({
      label,
      field: 'trace.length',
      actual: actualTrace.length,
      expected: expectedTrace.length,
    });
  }
  const len = Math.min(actualTrace.length, expectedTrace.length);
  for (let i = 0; i < len; i += 1) {
    const a = actualTrace[i];
    const e = expectedTrace[i];
    if (!deepSame(a, e)) {
      const keys = new Set([...Object.keys(a ?? {}), ...Object.keys(e ?? {})]);
      for (const key of keys) {
        if (!deepSame(a?.[key], e?.[key])) {
          diffs.push({
            label: `${label}@${i}`,
            step: i,
            field: key,
            actual: formatCanonicalValue(a?.[key]),
            expected: formatCanonicalValue(e?.[key]),
          });
        }
      }
    }
  }
  return diffs;
}

// ============================================================================
// Archetype A Differential Execution (Values + Branches + Actions + Observers
// + Signals + Reentry + Direct-IR Fail Rollback + React Adapter)
// ============================================================================

export function readValuesSnapshot(spec, handle, textFn, isAdapter = false) {
  const opt = spec.options;
  const readField = (name) => (isAdapter ? handle[name].get() : handle[name]);
  const out = {
    count: readField('count'),
    second: readField('second'),
    tag: readField('tag'),
    flag: readField('flag'),
    log: readField('log'),
    score: readField('score'),
    caption: readField('caption'),
    text: textFn(),
  };
  if (opt.enableRecordCheck) out.recordSame = readField('recordSame');
  if (opt.enableListCheck) out.listSame = readField('listSame');
  if (opt.enableUnicodeCheck) out.foldedMatch = readField('foldedMatch');
  if (opt.enableMatchStep) out.matchTag = readField('matchTag');
  return out;
}

function normalizeReceipt(receipt) {
  if (!receipt || typeof receipt !== 'object') return receipt;
  const out = { status: receipt.status };
  if (Object.hasOwn(receipt, 'value')) out.value = receipt.value;
  if (Object.hasOwn(receipt, 'reason')) out.reason = receipt.reason;
  return out;
}

export async function runValuesBranchesDifferential(
  spec,
  sourceText,
  schedule,
  {
    includeRollback = true,
    includeReentry = true,
    includeReactAdapter = true,
    includeNativeAudit = true,
    targets = ['react', 'vue3', 'vue2', 'web-components'],
    mutateTargetCode = null,
  } = {}
) {
  const irAuthored = compileAuthoredSource(sourceText, spec.publicName);
  const irWithRollback = includeRollback ? augmentIrWithRollbackFail(irAuthored) : irAuthored;
  if (includeRollback) {
    assert.deepEqual(validateComponent(irWithRollback), [], 'rollback-augmented IR must validate');
  }

  const effectiveSchedule = includeRollback
    ? [...schedule, { kind: 'action', name: 'abortRollback', args: [] }]
    : [...schedule];

  // 1. Independent Expected Model (zero compiler code!)
  const expectedOracle = createValuesBranchesOracle(spec);
  const expectedTrace = [
    { step: 'initial', snapshot: expectedOracle.initialSnapshot(), emitted: [] },
  ];
  for (let i = 0; i < effectiveSchedule.length; i += 1) {
    const op = effectiveSchedule[i];
    const res = expectedOracle.apply(op);
    expectedTrace.push({
      step: `${i}:${op.name}`,
      receipt: res.receipt,
      snapshot: res.snapshot,
      emitted: res.emitted,
    });
  }

  // 2. Reference Interpreter
  const refEmitted = [];
  const refUnit = lowerReference(irWithRollback)({
    listeners: spec.options.enableSignal
      ? {
          changed: (payload) => {
            refEmitted.push({ signal: 'changed', payload });
          },
        }
      : {},
  });
  const referenceTrace = [];
  try {
    referenceTrace.push({
      step: 'initial',
      snapshot: readValuesSnapshot(spec, refUnit.handle, () => refUnit.text),
      emitted: [...refEmitted],
    });
    for (let i = 0; i < effectiveSchedule.length; i += 1) {
      const op = effectiveSchedule[i];
      const receipt = refUnit.handle[op.name](...op.args);
      referenceTrace.push({
        step: `${i}:${op.name}`,
        receipt: normalizeReceipt(receipt),
        snapshot: readValuesSnapshot(spec, refUnit.handle, () => refUnit.text),
        emitted: [...refEmitted],
      });
    }
  } finally {
    refUnit.dispose();
  }

  // 3. Compiled Web Targets
  const targetTraces = {};
  const generatedByTarget = {};
  const reentryResults = {};

  for (const target of targets) {
    const emit = WEB_EMITTERS[target];
    let code = emit(irWithRollback);
    assertGeneratedTsParses(code, target, spec.publicName);
    if (mutateTargetCode) {
      code = mutateTargetCode(target, code);
    }
    generatedByTarget[target] = code;

    const emitted = [];
    const listeners = spec.options.enableSignal
      ? { changed: (payload) => emitted.push({ signal: 'changed', payload }) }
      : {};

    const unit = await mountWebTarget(target, code, spec.publicName, { listeners });
    const trace = [];
    try {
      trace.push({
        step: 'initial',
        snapshot: readValuesSnapshot(spec, unit.handle(), () => unit.text()),
        emitted: [...emitted],
      });
      for (let i = 0; i < effectiveSchedule.length; i += 1) {
        const op = effectiveSchedule[i];
        const receipt = await unit.act(() => unit.handle()[op.name](...op.args));
        trace.push({
          step: `${i}:${op.name}`,
          receipt: normalizeReceipt(receipt),
          snapshot: readValuesSnapshot(spec, unit.handle(), () => unit.text()),
          emitted: [...emitted],
        });
      }
    } finally {
      await unit.dispose();
    }
    targetTraces[target] = trace;

    // Re-entry probe: listener re-entrantly invokes setTag('reentered') -> must queue behind commit!
    if (includeReentry && spec.options.enableSignal) {
      let queuedReceipt = null;
      let listenerSawCommittedCount = null;
      let reenteredOnce = false;
      const reUnit = await mountWebTarget(target, code, spec.publicName, {
        listeners: {
          changed: () => {
            if (!reenteredOnce) {
              reenteredOnce = true;
              listenerSawCommittedCount = reUnit.handle().count;
              queuedReceipt = reUnit.handle().setTag('reentered');
            }
          },
        },
      });
      try {
        const outerReceipt = await reUnit.act(() => reUnit.handle().step(1, 'outer'));
        let completionStatus = null;
        if (queuedReceipt?.status === 'queued') {
          const done = await reUnit.act(() => queuedReceipt.completion);
          completionStatus = done?.status;
        }
        reentryResults[target] = {
          outerStatus: outerReceipt?.status,
          outerValue: outerReceipt?.value,
          listenerSawCommittedCount,
          queuedStatus: queuedReceipt?.status,
          completionStatus,
          finalTag: reUnit.handle().tag,
        };
      } finally {
        await reUnit.dispose();
      }
    }
  }

  // 4. React Adapter (on authored source — excluding direct-IR-only `abortRollback`)
  let adapterTrace = null;
  let adapterExpectedTrace = null;
  if (includeReactAdapter && !mutateTargetCode) {
    const React = require('react');
    const { createRoot } = require('react-dom/client');
    const createReactAdapter = await loadCreateReactAdapter();
    const adapt = createReactAdapter(React);
    const proto = loadAuthoredPrototype(sourceText);
    const AdapterComponent = adapt(proto);
    const win = ensureHappyDom();
    const host = win.document.body.appendChild(win.document.createElement('section'));
    const root = createRoot(host);
    const ref = React.createRef();
    const adapterEmitted = [];
    const listenerProps = spec.options.enableSignal
      ? { onChanged: (payload) => adapterEmitted.push({ signal: 'changed', payload }) }
      : {};

    adapterTrace = [];
    // Compute matching expected slice (without receipts & without direct-IR abortRollback)
    adapterExpectedTrace = expectedTrace
      .slice(0, schedule.length + 1)
      .map(({ step, snapshot, emitted }) => ({ step, snapshot, emitted }));

    try {
      await React.act(async () => {
        root.render(React.createElement(AdapterComponent, { ref, ...listenerProps }));
        await flush();
      });
      adapterTrace.push({
        step: 'initial',
        snapshot: readValuesSnapshot(
          spec,
          ref.current.getExposes(),
          () => host.textContent ?? '',
          true
        ),
        emitted: [...adapterEmitted],
      });
      for (let i = 0; i < schedule.length; i += 1) {
        const op = schedule[i];
        await React.act(async () => {
          ref.current.getExposes()[op.name](...op.args);
          await flush();
          await flush();
        });
        adapterTrace.push({
          step: `${i}:${op.name}`,
          snapshot: readValuesSnapshot(
            spec,
            ref.current.getExposes(),
            () => host.textContent ?? '',
            true
          ),
          emitted: [...adapterEmitted],
        });
      }
    } finally {
      await React.act(async () => {
        root.unmount();
        await flush();
      });
      host.remove();
    }
  }

  // 5. Native GPUI / Flutter source emission audit
  const nativeAudit = includeNativeAudit ? auditNativeEmissions(irWithRollback) : {};

  // Compute all diffs against independent expected model AND reference model
  const diffs = {
    referenceVsExpected: diffRawTraces(referenceTrace, expectedTrace, 'reference-vs-expected'),
    targetsVsExpected: {},
    targetsVsReference: {},
    adapterVsExpected: adapterTrace
      ? diffRawTraces(adapterTrace, adapterExpectedTrace, 'react-adapter-vs-expected')
      : [],
  };
  for (const target of targets) {
    diffs.targetsVsExpected[target] = diffRawTraces(
      targetTraces[target],
      expectedTrace,
      `${target}-vs-expected`
    );
    diffs.targetsVsReference[target] = diffRawTraces(
      targetTraces[target],
      referenceTrace,
      `${target}-vs-reference`
    );
  }

  return {
    irAuthored,
    irWithRollback,
    expectedTrace,
    referenceTrace,
    targetTraces,
    adapterTrace,
    reentryResults,
    nativeAudit,
    generatedByTarget,
    diffs,
  };
}

// ============================================================================
// Archetype B Differential Execution (Async Tasks: latest / serial / parallel,
// multi-await carried locals, cancellation, disposal + React Adapter)
// ============================================================================

function createAsyncLoader() {
  const requests = [];
  const load = (label, signal) =>
    new Promise((resolve) => {
      requests.push({ label, signal, settle: resolve, resolved: false });
    });
  const resolveRequest = (label, value) => {
    const req = requests.find((r) => !r.resolved && r.label === label);
    if (!req) return false;
    req.resolved = true;
    req.settle(value);
    return true;
  };
  const requestSnapshot = () =>
    requests.map((r) => [
      r.label,
      r.resolved ? false : r.signal.aborted,
      r.resolved ? 'resolved' : 'pending',
    ]);
  return { requests, load, resolveRequest, requestSnapshot };
}

export async function runAsyncTasksDifferential(
  spec,
  sourceText,
  schedule,
  {
    includeReactAdapter = true,
    includeNativeAudit = true,
    targets = ['react', 'vue3', 'vue2', 'web-components'],
    mutateTargetCode = null,
  } = {}
) {
  const ir = compileAuthoredSource(sourceText, spec.publicName);

  // 1. Independent Expected Oracle
  const oracle = createAsyncTasksOracle(spec);
  const expectedTrace = [];
  for (let i = 0; i < schedule.length; i += 1) {
    expectedTrace.push({ step: `${i}:${schedule[i].kind}`, ...oracle.apply(schedule[i]) });
  }

  // Helper to run schedule against any runtime driver
  async function executeDriver(driver) {
    const loader = createAsyncLoader();
    const units = new Map();
    const trace = [];
    const takeSnap = (index, op) => {
      const logs = {};
      for (const [ownerId, unit] of units) {
        logs[ownerId] = unit.log();
        assert.equal(
          unit.text(),
          logs[ownerId],
          `${driver.name}@${index}: DOM text vs exposed log`
        );
      }
      return {
        step: `${index}:${op.kind}`,
        logs,
        requests: loader.requestSnapshot(),
      };
    };
    try {
      for (let i = 0; i < schedule.length; i += 1) {
        const op = schedule[i];
        if (op.kind === 'mount') {
          units.set(op.owner, await driver.mount(loader));
        } else if (op.kind === 'dispose') {
          const unit = units.get(op.owner);
          units.delete(op.owner);
          await unit.dispose();
        } else if (op.kind === 'start') {
          const fnName = op.task === 'primary' ? 'startPrimary' : 'startSecondary';
          await driver.act(() => units.get(op.owner).call(fnName, op.arg));
        } else if (op.kind === 'cancel') {
          const fnName = op.task === 'primary' ? 'cancelPrimary' : 'cancelSecondary';
          await driver.act(() => units.get(op.owner).call(fnName));
        } else if (op.kind === 'resolve') {
          await driver.act(() => {
            loader.resolveRequest(op.reqLabel, op.value);
          });
        }
        trace.push(takeSnap(i, op));
      }
    } finally {
      for (const unit of units.values()) await unit.dispose();
    }
    return trace;
  }

  // 2. Reference Model Driver
  const instantiate = lowerReference(ir);
  const externBindingId = ir.externs[0]?.binding?.id ?? 'load';
  const referenceTrace = await executeDriver({
    name: 'reference',
    async mount(loader) {
      const domain = createReferenceDomain();
      const root = instantiate({
        domain,
        externs: {
          [externBindingId]: loader.load,
          [spec.externName]: loader.load,
        },
      });
      return {
        call: (action, ...args) => root.handle[action](...args),
        log: () => root.handle.log,
        text: () => root.text,
        dispose: async () => {
          root.dispose();
          await flush();
        },
      };
    },
    async act(fn) {
      fn();
      await flush();
      await flush();
    },
  });

  // 3. Compiled Web Targets
  const targetTraces = {};
  for (const target of targets) {
    let code = WEB_EMITTERS[target](ir, {
      bindings: { [spec.externName]: { module: './stage5-loader', export: 'load' } },
    });
    assertGeneratedTsParses(code, target, spec.publicName);
    if (mutateTargetCode) code = mutateTargetCode(target, code);

    const React = target === 'react' ? require('react') : null;
    const Vue = target === 'vue2' ? require('vue2') : target === 'vue3' ? require('vue') : null;
    let activeLoad = () => Promise.reject(new Error('loader not bound'));
    targetTraces[target] = await executeDriver({
      name: target,
      async mount(loader) {
        activeLoad = loader.load;
        const unit = await mountWebTarget(target, code, spec.publicName, {
          extraDeps: { './stage5-loader': { load: (label, sig) => activeLoad(label, sig) } },
        });
        return {
          call: (action, ...args) => unit.handle()[action](...args),
          log: () => unit.handle().log,
          text: () => unit.text(),
          dispose: () => unit.dispose(),
        };
      },
      async act(fn) {
        if (React) {
          await React.act(async () => {
            await fn();
            await flush();
            await flush();
          });
          await flush();
        } else if (Vue) {
          await fn();
          await Vue.nextTick();
          await flush();
          await flush();
        } else {
          await fn();
          await flush();
          await flush();
        }
      },
    });
  }

  // 4. React Adapter Driver
  let adapterTrace = null;
  if (includeReactAdapter && !mutateTargetCode) {
    const React = require('react');
    const { createRoot } = require('react-dom/client');
    const createReactAdapter = await loadCreateReactAdapter();
    const adapt = createReactAdapter(React);
    const proto = loadAuthoredPrototype(sourceText);
    const win = ensureHappyDom();

    adapterTrace = await executeDriver({
      name: 'react-adapter',
      async mount(loader) {
        const bound = coreAuthoring.bindAuthoring(proto, {
          target: 'react',
          bind: coreAuthoring.bindTaskExtern(spec.externName, (signal, label) =>
            loader.load(label, signal)
          ),
        });
        const Component = adapt(bound);
        const host = win.document.body.appendChild(win.document.createElement('section'));
        const root = createRoot(host);
        const ref = React.createRef();
        await React.act(async () => {
          root.render(React.createElement(Component, { ref }));
          await flush();
        });
        return {
          call: (action, ...args) => ref.current.getExposes()[action](...args),
          log: () => ref.current.getExposes().log.get(),
          text: () => host.textContent ?? '',
          async dispose() {
            await React.act(async () => {
              root.unmount();
              await flush();
            });
            host.remove();
            await flush();
          },
        };
      },
      async act(fn) {
        await React.act(async () => {
          await fn();
          await flush();
          await flush();
        });
        await flush();
      },
    });
  }

  const diffs = {
    referenceVsExpected: diffRawTraces(
      referenceTrace,
      expectedTrace,
      'tasks-reference-vs-expected'
    ),
    targetsVsExpected: {},
    targetsVsReference: {},
    adapterVsExpected: adapterTrace
      ? diffRawTraces(adapterTrace, expectedTrace, 'tasks-adapter-vs-expected')
      : [],
  };
  for (const target of targets) {
    diffs.targetsVsExpected[target] = diffRawTraces(
      targetTraces[target],
      expectedTrace,
      `tasks-${target}-vs-expected`
    );
    diffs.targetsVsReference[target] = diffRawTraces(
      targetTraces[target],
      referenceTrace,
      `tasks-${target}-vs-reference`
    );
  }

  const nativeAudit = includeNativeAudit ? auditNativeEmissions(ir) : {};

  return { ir, expectedTrace, referenceTrace, targetTraces, adapterTrace, nativeAudit, diffs };
}

// ============================================================================
// Archetype C Differential Execution (Composition: Keyed Children + Context)
// ============================================================================

export async function runCompositionContextDifferential(
  spec,
  sourceText,
  schedule,
  { targets = ['react', 'vue3', 'vue2', 'web-components'] } = {}
) {
  const ir = compileAuthoredSource(sourceText, spec.publicName);

  const oracle = createCompositionContextOracle(spec);
  const expectedTrace = [{ step: 'initial', snapshot: oracle.initialSnapshot() }];
  for (let i = 0; i < schedule.length; i += 1) {
    expectedTrace.push({
      step: `${i}:${schedule[i].name}`,
      snapshot: oracle.apply(schedule[i]).snapshot,
    });
  }

  const refUnit = lowerReference(ir)({});
  const referenceTrace = [];
  try {
    const snap = () => ({
      ctxValue: refUnit.handle.ctxValue,
      childKey: refUnit.handle.childKey,
      note: refUnit.handle.note,
      text: refUnit.text,
    });
    referenceTrace.push({ step: 'initial', snapshot: snap() });
    for (let i = 0; i < schedule.length; i += 1) {
      const op = schedule[i];
      refUnit.handle[op.name](...op.args);
      referenceTrace.push({ step: `${i}:${op.name}`, snapshot: snap() });
    }
  } finally {
    refUnit.dispose();
  }

  const targetTraces = {};
  for (const target of targets) {
    const code = WEB_EMITTERS[target](ir);
    assertGeneratedTsParses(code, target, spec.publicName);
    const unit = await mountWebTarget(target, code, spec.publicName);
    const trace = [];
    try {
      const snap = () => ({
        ctxValue: unit.handle().ctxValue,
        childKey: unit.handle().childKey,
        note: unit.handle().note,
        text: unit.text(),
      });
      trace.push({ step: 'initial', snapshot: snap() });
      for (let i = 0; i < schedule.length; i += 1) {
        const op = schedule[i];
        await unit.act(() => unit.handle()[op.name](...op.args));
        trace.push({ step: `${i}:${op.name}`, snapshot: snap() });
      }
    } finally {
      await unit.dispose();
    }
    targetTraces[target] = trace;
  }

  const nativeAudit = auditNativeEmissions(ir);

  const diffs = {
    referenceVsExpected: diffRawTraces(referenceTrace, expectedTrace, 'comp-reference-vs-expected'),
    targetsVsExpected: {},
    targetsVsReference: {},
  };
  for (const target of targets) {
    diffs.targetsVsExpected[target] = diffRawTraces(
      targetTraces[target],
      expectedTrace,
      `comp-${target}-vs-expected`
    );
    diffs.targetsVsReference[target] = diffRawTraces(
      targetTraces[target],
      referenceTrace,
      `comp-${target}-vs-reference`
    );
  }
  return { ir, expectedTrace, referenceTrace, targetTraces, nativeAudit, diffs };
}

// ============================================================================
// Archetype D Differential Execution (View/Owner Lifetimes + Input Deadline)
// ============================================================================

export async function runViewInputDifferential(
  spec,
  sourceText,
  schedule,
  { targets = ['react', 'vue3', 'vue2', 'web-components'], mutateTargetCode = null } = {}
) {
  const ir = compileAuthoredSource(sourceText, spec.publicName);
  const oracle = createViewInputOracle(spec);
  const expectedTrace = [{ step: 'initial', snapshot: oracle.initialSnapshot() }];
  for (let i = 0; i < schedule.length; i += 1) {
    expectedTrace.push({
      step: `${i}:${schedule[i].kind}`,
      snapshot: oracle.apply(schedule[i]),
    });
  }
  expectedTrace.push({ step: 'disposed', snapshot: oracle.onDispose() });

  // Reference execution
  const refEntries = [];
  const refUnit = lowerReference(ir)({
    listeners: { entry: (v) => refEntries.push(v) },
  });
  const referenceTrace = [];
  const refSnap = (defaultPrevented = null, postDisposeStatus = null) => ({
    guarded: refUnit.handle.guarded,
    keys: refUnit.handle.keys,
    entries: [...refEntries],
    defaultPrevented,
    postDisposeStatus,
  });
  try {
    referenceTrace.push({ step: 'initial', snapshot: refSnap(null) });
    for (let i = 0; i < schedule.length; i += 1) {
      const op = schedule[i];
      if (op.kind === 'keydown') {
        let prevented = false;
        refUnit.dispatch('key.down', {
          facts: {
            key: op.key,
            code: op.code,
            repeat: false,
            altKey: false,
            ctrlKey: false,
            metaKey: false,
            shiftKey: false,
          },
          preventDefault: () => {
            prevented = true;
          },
        });
        referenceTrace.push({ step: `${i}:${op.kind}`, snapshot: refSnap(prevented) });
      } else {
        refUnit.handle[op.name](...op.args);
        referenceTrace.push({ step: `${i}:${op.kind}`, snapshot: refSnap(null) });
      }
    }
  } finally {
    refUnit.dispose();
  }
  const refRetired = refUnit.handle.setGuarded(false);
  referenceTrace.push({
    step: 'disposed',
    snapshot: refSnap(null, refRetired?.status ?? null),
  });

  // Compiled Web targets
  const win = ensureHappyDom();
  const targetTraces = {};
  for (const target of targets) {
    let code = WEB_EMITTERS[target](ir);
    assertGeneratedTsParses(code, target, spec.publicName);
    if (mutateTargetCode) code = mutateTargetCode(target, code);
    const entries = [];
    const unit = await mountWebTarget(target, code, spec.publicName, {
      listeners: { entry: (v) => entries.push(v) },
    });
    const trace = [];
    const snap = (defaultPrevented = null, postDisposeStatus = null) => ({
      guarded: unit.handle().guarded,
      keys: unit.handle().keys,
      entries: [...entries],
      defaultPrevented,
      postDisposeStatus,
    });
    let savedHandle = null;
    try {
      savedHandle = unit.handle();
      trace.push({ step: 'initial', snapshot: snap(null) });
      for (let i = 0; i < schedule.length; i += 1) {
        const op = schedule[i];
        if (op.kind === 'keydown') {
          let prevented = false;
          await unit.act(() => {
            const btn = unit.rootEl();
            assert.ok(btn, `${target}@${i}: root element must exist when dispatching keydown`);
            const ev = new win.KeyboardEvent('keydown', {
              key: op.key,
              code: op.code,
              cancelable: true,
              bubbles: true,
            });
            btn.dispatchEvent(ev);
            prevented = ev.defaultPrevented;
          });
          trace.push({ step: `${i}:${op.kind}`, snapshot: snap(prevented) });
        } else {
          await unit.act(() => unit.handle()[op.name](...op.args));
          trace.push({ step: `${i}:${op.kind}`, snapshot: snap(null) });
        }
      }
    } finally {
      await unit.dispose();
    }
    const postDispose = savedHandle?.setGuarded?.(false);
    trace.push({
      step: 'disposed',
      snapshot: {
        guarded: trace[trace.length - 1].snapshot.guarded,
        keys: trace[trace.length - 1].snapshot.keys,
        entries: [...entries],
        defaultPrevented: null,
        postDisposeStatus: postDispose?.status ?? null,
      },
    });
    targetTraces[target] = trace;
  }

  const diffs = {
    referenceVsExpected: diffRawTraces(referenceTrace, expectedTrace, 'view-reference-vs-expected'),
    targetsVsExpected: {},
    targetsVsReference: {},
  };
  for (const target of targets) {
    diffs.targetsVsExpected[target] = diffRawTraces(
      targetTraces[target],
      expectedTrace,
      `view-${target}-vs-expected`
    );
    diffs.targetsVsReference[target] = diffRawTraces(
      targetTraces[target],
      referenceTrace,
      `view-${target}-vs-reference`
    );
  }
  return { ir, expectedTrace, referenceTrace, targetTraces, diffs };
}

// ============================================================================
// Archetype E Differential Execution (Mount-Latched Capture Identity +
// Constrained Numeric State Atomic Rollback)
// ============================================================================

export async function runCaptureConstraintDifferential(
  spec,
  sourceText,
  schedule,
  { targets = ['react', 'vue3', 'vue2', 'web-components'], mutateTargetCode = null } = {}
) {
  const ir = compileAuthoredSource(sourceText, spec.publicName);

  // Independent expected trace
  let liveTag = spec.initialTag;
  const captured = spec.initialTag;
  let val = spec.initialVal;
  let companion = 0;
  const expectedEmitted = [];
  const makeExpected = (rejected = false) => ({
    captured,
    liveTag,
    val,
    companion,
    text: `${captured}::${liveTag}`,
    emitted: [...expectedEmitted],
    rejected,
  });
  const expectedTrace = [{ step: 'initial', snapshot: makeExpected(false) }];
  const refStepIndices = [0];
  for (let i = 0; i < schedule.length; i += 1) {
    const op = schedule[i];
    if (op.kind === 'setProps') {
      liveTag = op.props.seedTag;
      expectedTrace.push({ step: `${i}:setProps`, snapshot: makeExpected(false) });
      refStepIndices.push(i + 1);
    } else if (op.kind === 'action' && op.name === 'trySet') {
      const next = op.args[0];
      const valid =
        Number.isInteger(next) &&
        next >= spec.min &&
        next <= spec.max &&
        (next - spec.min) % spec.step === 0;
      if (valid) {
        val = next;
        companion += 1;
        expectedEmitted.push(next);
        expectedTrace.push({ step: `${i}:trySet`, snapshot: makeExpected(false) });
        refStepIndices.push(i + 1);
      } else {
        expectedTrace.push({ step: `${i}:trySet`, snapshot: makeExpected(true) });
      }
    }
  }

  // Reference interpreter execution across capture identity, prop updates, and valid constrained writes
  const seedTagProp = ir.props.find((p) => p.name === 'seedTag');
  assert.ok(seedTagProp, 'capture-constraint IR must declare seedTag prop');
  const refEmitted = [];
  const refUnit = lowerReference(ir)({
    props: { [seedTagProp.id]: spec.initialTag },
    listeners: { changed: (v) => refEmitted.push(v) },
  });
  const referenceTrace = [];
  const refSnap = () => ({
    captured: refUnit.handle.captured,
    liveTag: refUnit.handle.liveTag,
    val: refUnit.handle.val,
    companion: refUnit.handle.companion,
    text: refUnit.text,
    emitted: [...refEmitted],
    rejected: false,
  });
  try {
    referenceTrace.push({ step: 'initial', snapshot: refSnap() });
    for (let i = 0; i < schedule.length; i += 1) {
      const op = schedule[i];
      if (op.kind === 'setProps') {
        refUnit.updateProps({ [seedTagProp.id]: op.props.seedTag });
        referenceTrace.push({ step: `${i}:setProps`, snapshot: refSnap() });
      } else if (op.kind === 'action' && op.name === 'trySet' && !op.expectReject) {
        refUnit.handle.trySet(...op.args);
        referenceTrace.push({ step: `${i}:trySet`, snapshot: refSnap() });
      }
    }
  } finally {
    refUnit.dispose();
  }

  const targetTraces = {};
  for (const target of targets) {
    let code = WEB_EMITTERS[target](ir);
    assertGeneratedTsParses(code, target, spec.publicName);
    if (mutateTargetCode) code = mutateTargetCode(target, code);

    const emitted = [];
    const unit = await mountWebTarget(target, code, spec.publicName, {
      initialProps: { seedTag: spec.initialTag },
      listeners: { changed: (v) => emitted.push(v) },
    });
    const trace = [];
    const snap = (rejected = false) => ({
      captured: unit.handle().captured,
      liveTag: unit.handle().liveTag,
      val: unit.handle().val,
      companion: unit.handle().companion,
      text: unit.text(),
      emitted: [...emitted],
      rejected,
    });
    try {
      trace.push({ step: 'initial', snapshot: snap(false) });
      for (let i = 0; i < schedule.length; i += 1) {
        const op = schedule[i];
        if (op.kind === 'setProps') {
          await unit.setProps(op.props);
          trace.push({ step: `${i}:setProps`, snapshot: snap(false) });
        } else if (op.kind === 'action' && op.name === 'trySet') {
          let rejected = false;
          try {
            await unit.act(() => unit.handle().trySet(...op.args));
          } catch (err) {
            if (err instanceof RangeError) rejected = true;
            else throw err;
          }
          trace.push({ step: `${i}:trySet`, snapshot: snap(rejected) });
        }
      }
    } finally {
      await unit.dispose();
    }
    targetTraces[target] = trace;
  }

  const expectedRefSlice = refStepIndices.map((idx) => expectedTrace[idx]);
  const diffs = {
    referenceVsExpected: diffRawTraces(
      referenceTrace,
      expectedRefSlice,
      'capture-reference-vs-expected'
    ),
    targetsVsExpected: {},
    targetsVsReference: {},
  };
  for (const target of targets) {
    diffs.targetsVsExpected[target] = diffRawTraces(
      targetTraces[target],
      expectedTrace,
      `capture-${target}-vs-expected`
    );
    const targetRefSlice = refStepIndices.map((idx) => targetTraces[target][idx]);
    diffs.targetsVsReference[target] = diffRawTraces(
      targetRefSlice,
      referenceTrace,
      `capture-${target}-vs-reference`
    );
  }
  return { ir, expectedTrace, referenceTrace, targetTraces, diffs };
}
