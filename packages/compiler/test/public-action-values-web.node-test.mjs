import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
import { chromium } from 'playwright-core';
import ts from 'typescript';
import { emitReact } from '../src/targets/react.ts';
import { emitVue2 } from '../src/targets/vue2.ts';
import { emitVue3 } from '../src/targets/vue3.ts';
import { emitWebComponents } from '../src/targets/web-components.ts';
import { analyzeComponent } from '../src/middle.ts';
import { CodeWriter } from '../src/emit/code-writer.ts';
import { supportsLocalModule } from '../src/emit/typescript-local.ts';
import { returnedValues, scalarPublicValues } from './fixtures/public-action-values.mjs';
import {
  contextProvider,
  contextReader,
  lifecycleCounter,
  nativeTaskCounter,
  nativeTaskMultiAwait,
  nativeTaskResult,
  latchedVersion,
  localCounter,
} from './fixtures/backend-programs.ts';

function multiInputLatchedVersion() {
  const ir = latchedVersion(),
    source = ir.source;
  ir.props = [...ir.props, { id: 'marker', name: 'marker', type: 'text', source }];
  ir.actions = [...ir.actions, { name: 'readMarker', fn: 'readMarker' }];
  ir.projections = [...ir.projections, { name: 'marker', fn: 'currentMarker' }];
  ir.behaviors = [
    ...ir.behaviors,
    {
      binding: { id: 'currentMarker', name: 'currentMarker', type: 'text', source },
      phase: 'pure',
      params: [],
      dependencies: ['marker'],
      body: [{ kind: 'return', value: { kind: 'prop', id: 'marker' }, source }],
    },
    {
      binding: { id: 'readMarker', name: 'readMarker', type: 'text', source },
      phase: 'action',
      params: [],
      dependencies: ['marker'],
      body: [{ kind: 'return', value: { kind: 'prop', id: 'marker' }, source }],
    },
  ];
  return ir;
}

function nativeControlCounter() {
  const ir = localCounter(),
    source = ir.source;
  ir.id = 'native-control-counter';
  ir.name = 'NativeControlCounter';
  ir.props = [...ir.props, { id: 'disabled', name: 'disabled', type: 'bool', source }];
  ir.behaviors = [
    ...ir.behaviors,
    {
      binding: { id: 'isDisabled', name: 'isDisabled', type: 'bool', source },
      phase: 'pure',
      params: [],
      dependencies: ['disabled'],
      body: [{ kind: 'return', value: { kind: 'prop', id: 'disabled' }, source }],
    },
    {
      binding: { id: 'currentTone', name: 'currentTone', type: 'tokens', source },
      phase: 'pure',
      params: [],
      dependencies: [],
      body: [
        {
          kind: 'return',
          value: { kind: 'lit', value: { kind: 'tokens', values: ['native-control'] } },
          source,
        },
      ],
    },
  ];
  ir.view = {
    ...ir.view,
    tag: 'button',
    style: 'currentTone',
    disabled: 'isDisabled',
    activate: 'increment',
    children: [],
  };
  return ir;
}

function scalarActivationCounter() {
  const ir = localCounter();
  ir.id = 'scalar-activation-counter';
  ir.name = 'ScalarActivationCounter';
  ir.view = { ...ir.view, tag: 'button', activate: 'increment', children: [] };
  return ir;
}

const require = createRequire(import.meta.url);
const compiler = fileURLToPath(new URL('../', import.meta.url));
const targets = {
  react: emitReact,
  vue2: emitVue2,
  vue3: emitVue3,
  'web-components': emitWebComponents,
};
const modernTargets = {
  react: (ir) => emitReact(ir, { minimumReact: '19.2' }),
  vue2: emitVue2,
  vue3: emitVue3,
};

function typecheck(generated, target) {
  const file = fileURLToPath(new URL(`./returned-values-${target}.generated.ts`, import.meta.url));
  const consumer = `
    declare const instance: ${target === 'web-components' ? 'ReturnedValues' : 'ReturnedValuesHandle'};
    const numberResult = instance.increment(1);
    if (numberResult.status === 'committed' || numberResult.status === 'effect-failed') {
      const value: number = numberResult.value;
      // @ts-expect-error numeric outcomes cannot be read as text
      const text: string = numberResult.value;
    }
    if (numberResult.status === 'queued') numberResult.completion.then(result => {
      if (result.status === 'committed') { const value: number = result.value; }
    });
    const snapshotResult = instance.snapshot(true);
    if (snapshotResult.status === 'committed') {
      const total: number = snapshotResult.value.total, label: string = snapshotResult.value.label;
      // @ts-expect-error declared action records remain readonly
      snapshotResult.value.total = 0;
    }
    const textResult = instance.echo('hello');
    if (textResult.status === 'committed') { const value: string = textResult.value; }
  `;
  const options = {
    target: ts.ScriptTarget.ES2022,
    module: ts.ModuleKind.ESNext,
    moduleResolution: ts.ModuleResolutionKind.Bundler,
    types: [],
    strict: true,
    noEmit: true,
    allowImportingTsExtensions: true,
    ...(target === 'vue2' && { paths: { vue: [require.resolve('vue2/types/index.d.ts')] } }),
  };
  const host = ts.createCompilerHost(options),
    getSourceFile = host.getSourceFile;
  host.getSourceFile = (name, ...args) =>
    name === file
      ? ts.createSourceFile(name, generated + consumer, args[0], true)
      : getSourceFile(name, ...args);
  const diagnostics = ts.getPreEmitDiagnostics(ts.createProgram([file], options, host));
  assert.deepEqual(
    diagnostics.map((d) => ts.flattenDiagnosticMessageText(d.messageText, '\n')),
    []
  );
}

const mount = {
  react: `import { createElement, createRef } from 'react';
    import { createRoot } from 'react-dom/client'; import { flushSync } from 'react-dom';
    function mount(onChanged) {
      const host = document.body.appendChild(document.createElement('main')), ref = createRef();
      const root = createRoot(host);
      flushSync(() => root.render(createElement(ReturnedValues, { ref, onChanged })));
      return { handle: ref.current, dispose() { flushSync(() => root.unmount()); host.remove(); } };
    }`,
  vue3: `import { createApp, h, ref } from 'vue';
    function mount(onChanged) {
      const host = document.body.appendChild(document.createElement('main')), handle = ref();
      const app = createApp({ render: () => h(ReturnedValues, { ref: handle, onChanged }) });
      app.mount(host);
      return { handle: handle.value, dispose() { app.unmount(); host.remove(); } };
    }`,
  vue2: `import Vue from 'vue';
    function mount(onChanged) {
      const host = document.body.appendChild(document.createElement('main'));
      const vm = new Vue({ render: h => h(ReturnedValues, { ref: 'probe', on: { changed: onChanged } }) }).$mount();
      host.append(vm.$el);
      return { handle: vm.$refs.probe.handle, dispose() { vm.$destroy(); host.remove(); } };
    }`,
  'web-components': `customElements.define('returned-values-probe', ReturnedValues);
    function mount(onChanged) {
      const element = new ReturnedValues();
      element.addEventListener('changed', event => onChanged(event.detail));
      document.body.append(element);
      return { handle: element, dispose() { element.remove(); } };
    }`,
};

const client = `import { ReturnedValues } from 'generated:ReturnedValues';
  window.exerciseReturnedValues = async () => {
    const events = []; let queued;
    const instance = mount(old => {
      events.push({ old, current: instance.handle.current });
      queued = instance.handle.increment(10);
    });
    const handle = instance.handle;
    try {
      const names = ['e\\u0301', '\\u{1f642}'];
      const item = { ['__proto__']: -0, names };
      const ok = handle.roundTrip({ kind: 'present', value: { kind: 'ok', item } });
      const snapshot = ok.value.value.item;
      names[0] = 'changed';
      const domain = {
        status: ok.status,
        own: Object.hasOwn(snapshot, '__proto__'),
        normal: Object.getPrototypeOf(snapshot) === Object.prototype,
        negative: Object.is(snapshot.__proto__, -0),
        frozen: [ok.value, ok.value.value, snapshot, snapshot.names].every(Object.isFrozen),
        names: snapshot.names,
        omitted: handle.roundTrip({ kind: 'omitted' }),
        error: handle.roundTrip({ kind: 'present', value: { kind: 'err', error: 'refused' } }),
      };
      const initial = handle.increment(1);
      const detailed = handle.snapshot(true), brief = handle.snapshot(false), text = handle.echo('hello');
      const announced = handle.announce(2);
      if (queued?.status !== 'queued') throw new Error('Nested public action did not queue.');
      const completed = await queued.completion;
      const failed = handle.abort(), current = handle.current, idle = handle.idle();
      instance.dispose(); await new Promise(resolve => setTimeout(resolve, 0));
      const retired = handle.increment(1);
      return {
        domain, initial, detailed, brief, text, announced, completed, events, current,
        failed: { status: failed.status, reason: failed.reason, hasValue: Object.hasOwn(failed, 'value') },
        idle: { status: idle.status, hasValue: Object.hasOwn(idle, 'value') },
        retired: { status: retired.status, hasValue: Object.hasOwn(retired, 'value') },
      };
    } finally { instance.dispose(); }
  };
`;

function typecheckScalar(generated, target) {
  const file = fileURLToPath(
    new URL(`./scalar-public-values-${target}.generated.ts`, import.meta.url)
  );
  const consumer = `
    declare const instance: ScalarPublicValuesHandle;
    const result = instance.increment(1);
    if (result.status === 'committed' || result.status === 'effect-failed') {
      const value: number = result.value;
      // @ts-expect-error scalar action results are not text
      const text: string = result.value;
    }
    const current: number = instance.current;
  `;
  const options = {
    target: ts.ScriptTarget.ES2022,
    module: ts.ModuleKind.ESNext,
    moduleResolution: ts.ModuleResolutionKind.Bundler,
    types: [],
    strict: true,
    noEmit: true,
    allowImportingTsExtensions: true,
    ...(target === 'vue2' && { paths: { vue: [require.resolve('vue2/types/index.d.ts')] } }),
  };
  const host = ts.createCompilerHost(options),
    getSourceFile = host.getSourceFile;
  host.getSourceFile = (name, ...args) =>
    name === file
      ? ts.createSourceFile(name, generated + consumer, args[0], true)
      : getSourceFile(name, ...args);
  const diagnostics = ts.getPreEmitDiagnostics(ts.createProgram([file], options, host));
  assert.deepEqual(
    diagnostics.map((d) => ts.flattenDiagnosticMessageText(d.messageText, '\n')),
    [],
    `${target} scalar public module typechecks against the installed framework`
  );
}

function typecheckLatched(generated, target) {
  const file = fileURLToPath(new URL(`./latched-version-${target}.generated.ts`, import.meta.url));
  const consumer = `
    declare const instance: LatchedVersionHandle;
    const result = instance.verify(2);
    if (result.status === 'committed') { const status: 'committed' = result.status; }
    // @ts-expect-error latched verification requires a number
    instance.verify('bad');
    const current: number = instance.count;
  `;
  const options = {
    target: ts.ScriptTarget.ES2022,
    module: ts.ModuleKind.ESNext,
    moduleResolution: ts.ModuleResolutionKind.Bundler,
    types: [],
    strict: true,
    noEmit: true,
    allowImportingTsExtensions: true,
    ...(target === 'vue2' && { paths: { vue: [require.resolve('vue2/types/index.d.ts')] } }),
  };
  const host = ts.createCompilerHost(options),
    getSourceFile = host.getSourceFile;
  host.getSourceFile = (name, ...args) =>
    name === file
      ? ts.createSourceFile(name, generated + consumer, args[0], true)
      : getSourceFile(name, ...args);
  const diagnostics = ts.getPreEmitDiagnostics(ts.createProgram([file], options, host));
  assert.deepEqual(
    diagnostics.map((d) => ts.flattenDiagnosticMessageText(d.messageText, '\n')),
    [],
    `${target} latched public module typechecks against the installed framework`
  );
}

const scalarMount = {
  react: `import { createElement, createRef } from 'react';
    import { createRoot } from 'react-dom/client'; import { flushSync } from 'react-dom';
    function mount() { const host = document.body.appendChild(document.createElement('main')), ref = createRef();
      const root = createRoot(host); flushSync(() => root.render(createElement(ScalarPublicValues, { ref })));
      return { host, handle: ref.current, dispose() { flushSync(() => root.unmount()); host.remove(); } }; }`,
  vue3: `import { createApp, h, ref } from 'vue';
    function mount() { const host = document.body.appendChild(document.createElement('main')), handle = ref();
      const app = createApp({ render: () => h(ScalarPublicValues, { ref: handle }) }); app.mount(host);
      return { host, handle: handle.value, dispose() { app.unmount(); host.remove(); } }; }`,
  vue2: `import Vue from 'vue';
    function mount() { const host = document.body.appendChild(document.createElement('main'));
      const vm = new Vue({ render: h => h(ScalarPublicValues, { ref: 'probe' }) }).$mount(); host.append(vm.$el);
      return { host, handle: vm.$refs.probe.handle, dispose() { vm.$destroy(); host.remove(); } }; }`,
};

const scalarClient = `import { ScalarPublicValues } from 'generated:ScalarPublicValues';
  window.exerciseScalarPublicValues = () => {
    const instance = mount(), handle = instance.handle;
    try {
      const initial = handle.current, result = handle.increment(2), current = handle.current;
      let invalid;
      try { handle.increment('bad'); } catch (error) { invalid = error.code; }
      const text = instance.host.textContent;
      instance.dispose();
      const retired = handle.increment(1);
      return { initial, result, current, invalid, retired, text };
    } finally { instance.dispose(); }
  };
`;

const latchedMount = {
  react: `import { createElement, createRef } from 'react';
    import { createRoot } from 'react-dom/client'; import { flushSync } from 'react-dom';
    function mount() { const host = document.body.appendChild(document.createElement('main')), ref = createRef();
      const root = createRoot(host), appearance = projection => ({ color: projection.count === 2 ? 'red' : 'blue' });
      flushSync(() => root.render(createElement(LatchedVersion, { ref, initial: 2, appearance })));
      return { host, handle: ref.current, dispose() { flushSync(() => root.unmount()); host.remove(); } }; }`,
  vue3: `import { createApp, h, ref } from 'vue';
    function mount() { const host = document.body.appendChild(document.createElement('main')), handle = ref();
      const appearance = projection => ({ color: projection.count === 2 ? 'red' : 'blue' });
      const app = createApp({ render: () => h(LatchedVersion, { ref: handle, initial: 2, appearance }) }); app.mount(host);
      return { host, handle: handle.value, dispose() { app.unmount(); host.remove(); } }; }`,
  vue2: `import Vue from 'vue';
    function mount() { const host = document.body.appendChild(document.createElement('main'));
      const appearance = projection => ({ color: projection.count === 2 ? 'red' : 'blue' });
      const vm = new Vue({ render: h => h(LatchedVersion, { ref: 'probe', props: { initial: 2, appearance } }) }).$mount(); host.append(vm.$el);
      return { host, handle: vm.$refs.probe.handle, dispose() { vm.$destroy(); host.remove(); } }; }`,
};

const latchedClient = `import { LatchedVersion } from 'generated:LatchedVersion';
  window.exerciseLatchedVersion = () => {
    const instance = mount(), handle = instance.handle;
    try {
      const initial = handle.count, accepted = handle.verify(2), rejected = handle.verify(1);
      let invalid;
      try { handle.verify('bad'); } catch (error) { invalid = error.code; }
      const current = handle.count;
      const style = instance.host.firstElementChild?.style.color ?? '';
      instance.dispose();
      const retired = handle.verify(2);
      return {
        initial,
        accepted,
        rejected,
        invalid,
        current,
        retired,
        style,
        text: instance.host.textContent,
      };
    } finally { instance.dispose(); }
  };
`;

const multiInputMount = {
  react: `import { createElement, createRef } from 'react';
    import { createRoot } from 'react-dom/client'; import { flushSync } from 'react-dom';
    function mount() { const host = document.body.appendChild(document.createElement('main')), ref = createRef();
      const root = createRoot(host), appearance = projection => ({ color: projection.count === 2 ? 'red' : 'blue' });
      const render = (marker, initial) => flushSync(() => root.render(createElement(LatchedVersion, { ref, initial, marker, appearance })));
      render('first', 2);
      return { host, handle: ref.current, update(value) { render(value, 99); }, dispose() { flushSync(() => root.unmount()); host.remove(); } }; }`,
  vue3: `import { createApp, h, nextTick, ref } from 'vue';
    function mount() { const host = document.body.appendChild(document.createElement('main')), handle = ref(), marker = ref('first'), initial = ref(2);
      const appearance = projection => ({ color: projection.count === 2 ? 'red' : 'blue' });
      const app = createApp({ setup: () => () => h(LatchedVersion, { ref: handle, initial: initial.value, marker: marker.value, appearance }) }); app.mount(host);
      return { host, handle: handle.value, update(value) { marker.value = value; initial.value = 99; return nextTick(); }, dispose() { app.unmount(); host.remove(); } }; }`,
  vue2: `import Vue from 'vue';
    function mount() { const host = document.body.appendChild(document.createElement('main'));
      const appearance = projection => ({ color: projection.count === 2 ? 'red' : 'blue' });
      const vm = new Vue({ data: () => ({ marker: 'first', initial: 2 }), render(h) { return h(LatchedVersion, { ref: 'probe', props: { initial: this.initial, marker: this.marker, appearance } }); } }).$mount(); host.append(vm.$el);
      return { host, handle: vm.$refs.probe.handle, update(value) { vm.marker = value; vm.initial = 99; return vm.$nextTick(); }, dispose() { vm.$destroy(); host.remove(); } }; }`,
};

const multiInputClient = `import { LatchedVersion } from 'generated:LatchedVersion';
  window.exerciseMultiInput = async () => {
    const instance = mount(), handle = instance.handle;
    try {
      const before = handle.marker, beforeAction = handle.readMarker();
      await instance.update('second');
      const after = handle.marker, afterAction = handle.readMarker(), count = handle.count, accepted = handle.verify(2);
      instance.dispose();
      const retired = handle.readMarker();
      return { before, beforeAction, after, afterAction, count, accepted, retired };
    } finally { instance.dispose(); }
  };
`;

const controlMount = {
  react: `import { createElement, createRef } from 'react';
    import { createRoot } from 'react-dom/client'; import { flushSync } from 'react-dom';
    function mount() { const host = document.body.appendChild(document.createElement('main')), ref = createRef();
      const root = createRoot(host), appearance = projection => ({ color: projection.count ? 'green' : 'blue' });
      const render = disabled => flushSync(() => root.render(createElement(NativeControlCounter, { ref, initial: 0, disabled, appearance })));
      render(false);
      return { host, handle: ref.current, update(value) { render(value); }, dispose() { flushSync(() => root.unmount()); host.remove(); } }; }`,
  vue3: `import { createApp, h, nextTick, ref } from 'vue';
    function mount() { const host = document.body.appendChild(document.createElement('main')), handle = ref(), disabled = ref(false);
      const appearance = projection => ({ color: projection.count ? 'green' : 'blue' });
      const app = createApp({ setup: () => () => h(NativeControlCounter, { ref: handle, initial: 0, disabled: disabled.value, appearance }) }); app.mount(host);
      return { host, handle: handle.value, update(value) { disabled.value = value; return nextTick(); }, dispose() { app.unmount(); host.remove(); } }; }`,
  vue2: `import Vue from 'vue';
    function mount() { const host = document.body.appendChild(document.createElement('main'));
      const appearance = projection => ({ color: projection.count ? 'green' : 'blue' });
      const vm = new Vue({ data: () => ({ disabled: false }), render(h) { return h(NativeControlCounter, { ref: 'probe', props: { initial: 0, disabled: this.disabled, appearance } }); } }).$mount(); host.append(vm.$el);
      return { host, handle: vm.$refs.probe.handle, update(value) { vm.disabled = value; return vm.$nextTick(); }, dispose() { vm.$destroy(); host.remove(); } }; }`,
};

const controlClient = `import { NativeControlCounter } from 'generated:NativeControlCounter';
  window.prepareNativeControls = () => {
    const instance = mount(), button = instance.host.querySelector('button');
    window.nativeControl = { instance, button };
    return { count: instance.handle.count, className: button.className, color: button.style.color, disabled: button.disabled };
  };
  window.nativeControlState = () => ({ count: nativeControl.instance.handle.count, color: nativeControl.button.style.color, disabled: nativeControl.button.disabled });
`;

const scalarActivationMount = {
  react: `import { createElement, createRef } from 'react';
    import { createRoot } from 'react-dom/client'; import { flushSync } from 'react-dom';
    function mount() { const host = document.body.appendChild(document.createElement('main')), ref = createRef();
      const root = createRoot(host); flushSync(() => root.render(createElement(ScalarActivationCounter, { ref, initial: 0 })));
      return { host, handle: ref.current, dispose() { flushSync(() => root.unmount()); host.remove(); } }; }`,
  vue3: `import { createApp, h, ref } from 'vue';
    function mount() { const host = document.body.appendChild(document.createElement('main')), handle = ref();
      const app = createApp({ render: () => h(ScalarActivationCounter, { ref: handle, initial: 0 }) }); app.mount(host);
      return { host, handle: handle.value, dispose() { app.unmount(); host.remove(); } }; }`,
  vue2: `import Vue from 'vue';
    function mount() { const host = document.body.appendChild(document.createElement('main'));
      const vm = new Vue({ render: h => h(ScalarActivationCounter, { ref: 'probe', props: { initial: 0 } }) }).$mount(); host.append(vm.$el);
      return { host, handle: vm.$refs.probe.handle, dispose() { vm.$destroy(); host.remove(); } }; }`,
};

const scalarActivationClient = `import { ScalarActivationCounter } from 'generated:ScalarActivationCounter';
  window.exerciseScalarActivation = () => { const instance = mount(), button = instance.host.querySelector('button');
    try { const before = instance.handle.count; button.click(); return { before, after: instance.handle.count }; }
    finally { instance.dispose(); } };
`;

const contextReaderMount = {
  react: `import { createElement } from 'react';
    import { createRoot } from 'react-dom/client'; import { flushSync } from 'react-dom';
    function mount() { const host = document.body.appendChild(document.createElement('main')), provider = LEVEL.createProvider('first');
      const root = createRoot(host), render = () => flushSync(() => root.render(createElement(LEVEL.Provider, { value: provider }, createElement(ContextReader))));
      render(); return { host, update(value) { provider.publish(value); return new Promise(resolve => setTimeout(resolve, 0)); }, dispose() { flushSync(() => root.unmount()); host.remove(); } }; }`,
  vue3: `import { createApp, h, nextTick, provide, ref } from 'vue';
    function mount() { const host = document.body.appendChild(document.createElement('main')), value = ref('first');
      const app = createApp({ setup() { provide(LEVEL, () => value.value); return () => h(ContextReader); } }); app.mount(host);
      return { host, update(next) { value.value = next; return nextTick(); }, dispose() { app.unmount(); host.remove(); } }; }`,
  vue2: `import Vue from 'vue';
    function mount() { const host = document.body.appendChild(document.createElement('main'));
      const vm = new Vue({ data: () => ({ value: 'first' }), provide() { return { [LEVEL]: () => this.value }; }, render: h => h(ContextReader) }).$mount(); host.append(vm.$el);
      return { host, update(next) { vm.value = next; return vm.$nextTick(); }, dispose() { vm.$destroy(); host.remove(); } }; }`,
};

const contextReaderClient = `import { ContextReader, LEVEL } from 'generated:ContextReader';
  window.exerciseContextReader = async () => { const instance = mount();
    try { const before = instance.host.textContent; await instance.update('second'); return { before, after: instance.host.textContent }; }
    finally { instance.dispose(); } };
`;

const contextProviderMount = {
  react: `import { createElement } from 'react';
    import { createRoot } from 'react-dom/client'; import { flushSync } from 'react-dom';
    import { useContextSnapshot, useRequiredContext } from '@proto.ui/compiler/support/react';
    const ContextProbe = () => createElement('span', null, useContextSnapshot(useRequiredContext(LEVEL, 'ContextProbe')));
    function mount() { const host = document.body.appendChild(document.createElement('main')), root = createRoot(host);
      const render = value => flushSync(() => root.render(createElement(ContextProvider, { value }, createElement(ContextProbe))));
      render('first'); return { host, update: render, dispose() { flushSync(() => root.unmount()); host.remove(); } }; }`,
  vue3: `import { createApp, h, inject, nextTick, ref } from 'vue';
    const ContextProbe = { setup() { const source = inject(LEVEL); return () => h('span', source()); } };
    function mount() { const host = document.body.appendChild(document.createElement('main')), value = ref('first');
      const app = createApp({ render: () => h(ContextProvider, { value: value.value }, { default: () => h(ContextProbe) }) }); app.mount(host);
      return { host, update(next) { value.value = next; return nextTick(); }, dispose() { app.unmount(); host.remove(); } }; }`,
  vue2: `import Vue from 'vue';
    const ContextProbe = Vue.extend({ inject: { level: { from: LEVEL } }, render(h) { return h('span', [this.level()]); } });
    function mount() { const host = document.body.appendChild(document.createElement('main'));
      const vm = new Vue({ data: () => ({ value: 'first' }), render(h) { return h(ContextProvider, { props: { value: this.value } }, [h(ContextProbe)]); } }).$mount(); host.append(vm.$el);
      return { host, update(next) { vm.value = next; return vm.$nextTick(); }, dispose() { vm.$destroy(); host.remove(); } }; }`,
};

const contextProviderClient = `import { ContextProvider, LEVEL } from 'generated:ContextProvider';
  window.exerciseContextProvider = async () => { const instance = mount();
    try { const before = instance.host.textContent; await instance.update('second'); return { before, after: instance.host.textContent }; }
    finally { instance.dispose(); } };
`;

const lifecycleMount = {
  react: `import { createElement } from 'react';
    import { createRoot } from 'react-dom/client'; import { flushSync } from 'react-dom';
    function mount(onEnded) { const host = document.body.appendChild(document.createElement('main')), root = createRoot(host);
      flushSync(() => root.render(createElement(LifecycleCounter, { onEnded }))); return { host, dispose() { flushSync(() => root.unmount()); host.remove(); } }; }`,
  vue3: `import { createApp, h, nextTick } from 'vue';
    function mount(onEnded) { const host = document.body.appendChild(document.createElement('main'));
      const app = createApp({ render: () => h(LifecycleCounter, { onEnded }) }); app.mount(host);
      return { host, async dispose() { app.unmount(); await nextTick(); host.remove(); } }; }`,
};

const lifecycleClient = `import { LifecycleCounter } from 'generated:LifecycleCounter';
  window.exerciseLifecycle = async () => { const events = [], instance = mount(value => events.push(value));
    try { await new Promise(resolve => setTimeout(resolve, 0)); const before = instance.host.textContent; await instance.dispose(); return { before, events }; }
    finally { await instance.dispose(); } };
`;

const taskMount = {
  react: `import { createElement } from 'react';
    import { createRoot } from 'react-dom/client'; import { flushSync } from 'react-dom';
    function mount(onFinished) { const host = document.body.appendChild(document.createElement('main')), root = createRoot(host);
      flushSync(() => root.render(createElement(NativeTaskCounter, { onFinished }))); return { host, start() { host.querySelector('button').click(); }, dispose() { flushSync(() => root.unmount()); host.remove(); } }; }`,
  vue3: `import { createApp, h } from 'vue';
    function mount(onFinished) { const host = document.body.appendChild(document.createElement('main'));
      const app = createApp({ render: () => h(NativeTaskCounter, { onFinished }) }); app.mount(host);
      return { host, start() { host.querySelector('button').click(); }, dispose() { app.unmount(); host.remove(); } }; }`,
};

const taskClient = `import { NativeTaskCounter } from 'generated:NativeTaskCounter';
  window.exerciseNativeTask = async () => { const events = [], instance = mount(value => events.push(value));
    try { instance.start(); await new Promise(resolve => setTimeout(resolve, 25)); const done = instance.host.textContent;
      instance.dispose(); const retiredEvents = [], retired = mount(value => retiredEvents.push(value)); retired.start(); retired.dispose();
      await new Promise(resolve => setTimeout(resolve, 25)); return { done, events, retiredEvents }; }
    finally { instance.dispose(); } };
`;

const typedTaskMount = {
  react: taskMount.react.replaceAll('NativeTaskCounter', 'NativeTaskResult'),
  vue3: taskMount.vue3.replaceAll('NativeTaskCounter', 'NativeTaskResult'),
};

const typedTaskClient = `import { NativeTaskResult } from 'generated:NativeTaskResult';
  window.exerciseTypedNativeTask = async () => { const events = [], instance = mount(value => events.push(value));
    try { instance.start(); await new Promise(resolve => setTimeout(resolve, 25)); return {
      done: instance.host.textContent, events }; }
    finally { instance.dispose(); } };
`;

const multiTaskMount = {
  react: typedTaskMount.react.replaceAll('NativeTaskResult', 'NativeTaskMultiAwait'),
  vue3: typedTaskMount.vue3.replaceAll('NativeTaskResult', 'NativeTaskMultiAwait'),
};

const multiTaskClient = `import { NativeTaskMultiAwait } from 'generated:NativeTaskMultiAwait';
  window.exerciseMultiNativeTask = async () => { const events = [], instance = mount(value => events.push(value));
    try { instance.start(); instance.start(); await new Promise(resolve => setTimeout(resolve, 25));
      const done = instance.host.textContent; instance.dispose();
      const retiredEvents = [], retired = mount(value => retiredEvents.push(value)); retired.start(); retired.dispose();
      await new Promise(resolve => setTimeout(resolve, 25)); return { done, events, retiredEvents }; }
    finally { instance.dispose(); } };
`;

async function bundleGenerated(target, generated, { mount, client, namespace }) {
  return build({
    stdin: { contents: mount[target] + client, resolveDir: compiler },
    bundle: true,
    write: false,
    define: {
      'process.env.NODE_ENV': '"production"',
      __VUE_OPTIONS_API__: 'true',
      __VUE_PROD_DEVTOOLS__: 'false',
    },
    ...(target === 'vue2' && { alias: { vue: require.resolve('vue2') } }),
    plugins: [
      {
        name: `${namespace}-source`,
        setup(builder) {
          builder.onResolve({ filter: /^generated:/ }, ({ path }) => ({
            path,
            namespace,
          }));
          builder.onLoad({ filter: /.*/, namespace }, () => ({
            contents: generated,
            loader: 'ts',
            resolveDir: compiler,
          }));
        },
      },
    ],
  });
}

const bundleScalar = (target, generated) =>
  bundleGenerated(target, generated, {
    mount: scalarMount,
    client: scalarClient,
    namespace: 'scalar-public',
  });

const bundleLatched = (target, generated) =>
  bundleGenerated(target, generated, {
    mount: latchedMount,
    client: latchedClient,
    namespace: 'latched-public',
  });

test('public Web actions preserve typed immediate and queued values after commit', async (t) => {
  const ir = returnedValues();
  const { source } = ir;
  const add = (type) => `data:${ir.types.push({ ...type, source }) - 1}`;
  const record = (fields) =>
    add({
      kind: 'record',
      fields: Object.entries(fields).map(([name, type]) => ({ name, type, source })),
    });
  const names = add({ kind: 'text-list' });
  const item = record({ ['__proto__']: 'number', names });
  const result = add({
    kind: 'tagged',
    discriminant: 'kind',
    cases: [
      { tag: 'ok', payload: record({ item }), source },
      { tag: 'err', payload: record({ error: 'text' }), source },
    ],
  });
  const type = add({ kind: 'presence', value: result });
  ir.actions.push({ name: 'roundTrip', fn: 'roundTrip' });
  ir.behaviors.push({
    binding: { id: 'roundTrip', name: 'roundTrip', type, source },
    phase: 'action',
    params: [{ id: 'data', name: 'data', type, source }],
    dependencies: [],
    body: [{ kind: 'return', value: { kind: 'ref', id: 'data' }, source }],
  });
  const browser = await chromium.launch({ executablePath: process.env.PUI_CHROMIUM_EXECUTABLE });
  t.after(() => browser.close());
  for (const [target, emit] of Object.entries(targets))
    await t.test(target, async () => {
      assert.equal(supportsLocalModule(analyzeComponent(ir, target)), true);
      const generated = emit(ir);
      typecheck(generated, target);
      const bundle = await build({
        stdin: { contents: mount[target] + client, resolveDir: compiler },
        bundle: true,
        write: false,
        define: {
          'process.env.NODE_ENV': '"production"',
          __VUE_OPTIONS_API__: 'true',
          __VUE_PROD_DEVTOOLS__: 'false',
        },
        ...(target === 'vue2' && { alias: { vue: require.resolve('vue2') } }),
        plugins: [
          {
            name: 'returned-values-source',
            setup(builder) {
              builder.onResolve({ filter: /^generated:/ }, ({ path }) => ({
                path,
                namespace: 'returned-values',
              }));
              builder.onLoad({ filter: /.*/, namespace: 'returned-values' }, () => ({
                contents: generated,
                loader: 'ts',
                resolveDir: compiler,
              }));
            },
          },
        ],
      });
      const page = await browser.newPage(),
        errors = [];
      page.on('pageerror', (error) => errors.push(error.message));
      try {
        await page.addScriptTag({ content: bundle.outputFiles[0].text });
        assert.deepEqual(await page.evaluate(() => window.exerciseReturnedValues()), {
          domain: {
            status: 'committed',
            own: true,
            normal: true,
            negative: true,
            frozen: true,
            names: ['e\u0301', '\u{1f642}'],
            omitted: { status: 'committed', value: { kind: 'omitted' } },
            error: {
              status: 'committed',
              value: { kind: 'present', value: { kind: 'err', error: 'refused' } },
            },
          },
          initial: { status: 'committed', value: 1 },
          detailed: { status: 'committed', value: { total: 1, label: 'detailed' } },
          brief: { status: 'committed', value: { total: 1, label: 'brief' } },
          text: { status: 'committed', value: 'hello' },
          announced: { status: 'committed', value: 3 },
          completed: { status: 'committed', value: 13 },
          events: [{ old: 1, current: 3 }],
          current: 13,
          failed: { status: 'failed', reason: 'aborted', hasValue: false },
          idle: { status: 'committed', hasValue: false },
          retired: { status: 'disposed', hasValue: false },
        });
        assert.deepEqual(errors, []);
      } finally {
        await page.close();
      }
    });
});

test('the shared native module compiler owns a scalar public action and retained handle', async (t) => {
  const ir = scalarPublicValues();
  const complex = returnedValues();
  for (const method of ['line', 'raw', 'capture', 'toString'])
    t.mock.method(CodeWriter.prototype, method, () => {
      throw new Error('A retired complete emitter was reached by the scalar native path');
    });
  const browser = await chromium.launch({ executablePath: process.env.PUI_CHROMIUM_EXECUTABLE });
  t.after(() => browser.close());
  for (const [target, emit] of Object.entries(modernTargets))
    await t.test(target, async () => {
      const unit = analyzeComponent(ir, target);
      assert.equal(unit.bodies.get(ir.id).localOnly, false);
      assert.equal(supportsLocalModule(analyzeComponent(complex, target)), true);
      const generated = emit(ir);
      assert.match(generated, /dispatchAction/);
      assert.match(generated, /ScalarPublicValuesHandle/);
      typecheckScalar(generated, target);
      const bundle = await bundleScalar(target, generated);
      const page = await browser.newPage(),
        errors = [];
      page.on('pageerror', (error) => errors.push(error.message));
      try {
        await page.addScriptTag({ content: bundle.outputFiles[0].text });
        assert.deepEqual(await page.evaluate(() => window.exerciseScalarPublicValues()), {
          initial: 0,
          result: { status: 'committed', value: 2 },
          current: 2,
          invalid: 'invalid-host-value',
          retired: { status: 'disposed' },
          text: 'ready',
        });
        assert.deepEqual(errors, []);
      } finally {
        await page.close();
      }

      const mutated = generated.replace(/\+ delta/, '+ delta + 1');
      assert.notEqual(mutated, generated, `${target} mutation control changed generated code`);
      const mutatedBundle = await bundleScalar(target, mutated),
        mutationPage = await browser.newPage();
      try {
        await mutationPage.addScriptTag({ content: mutatedBundle.outputFiles[0].text });
        assert.notDeepEqual(
          await mutationPage.evaluate(() => window.exerciseScalarPublicValues()),
          {
            initial: 0,
            result: { status: 'committed', value: 2 },
            current: 2,
            invalid: 'invalid-host-value',
            retired: { status: 'disposed' },
            text: 'ready',
          },
          `${target} generated action mutation was not observable`
        );
      } finally {
        await mutationPage.close();
      }
    });
});

test('the shared native module compiler owns a readonly public verification transaction', async (t) => {
  const ir = latchedVersion();
  for (const method of ['line', 'raw', 'capture', 'toString'])
    t.mock.method(CodeWriter.prototype, method, () => {
      throw new Error('A retired complete emitter was reached by the latched native path');
    });
  const browser = await chromium.launch({ executablePath: process.env.PUI_CHROMIUM_EXECUTABLE });
  t.after(() => browser.close());
  for (const [target, emit] of Object.entries(modernTargets))
    await t.test(target, async () => {
      const unit = analyzeComponent(ir, target);
      assert.equal(unit.bodies.get(ir.id).localOnly, false);
      assert.equal(supportsLocalModule(unit), true);
      const generated = emit(ir);
      assert.match(generated, /dispatchAction/);
      assert.match(generated, /LatchedVersionHandle/);
      assert.match(generated, /ActionFailure/);
      typecheckLatched(generated, target);
      const bundle = await bundleLatched(target, generated),
        page = await browser.newPage(),
        errors = [];
      page.on('pageerror', (error) => errors.push(error.message));
      try {
        await page.addScriptTag({ content: bundle.outputFiles[0].text });
        const expected = {
          initial: 2,
          accepted: { status: 'committed' },
          rejected: {
            status: 'failed',
            reason: 'stale',
            source: ir.source,
          },
          invalid: 'invalid-host-value',
          current: 2,
          retired: { status: 'disposed' },
          style: 'red',
          text: '',
        };
        assert.deepEqual(await page.evaluate(() => window.exerciseLatchedVersion()), expected);
        assert.deepEqual(errors, []);
        const mutated = generated.replace(/(\bcount\b)\s*===\s*expected/, '$1 === expected + 1');
        assert.notEqual(
          mutated,
          generated,
          `${target} verification mutation changed generated code`
        );
        const mutatedBundle = await bundleLatched(target, mutated),
          mutationPage = await browser.newPage();
        try {
          await mutationPage.addScriptTag({ content: mutatedBundle.outputFiles[0].text });
          assert.notDeepEqual(
            await mutationPage.evaluate(() => window.exerciseLatchedVersion()),
            expected,
            `${target} generated verification mutation was not observable`
          );
        } finally {
          await mutationPage.close();
        }
      } finally {
        await page.close();
      }
    });
});

test('native public transactions retain the newest accepted multi-input props', async (t) => {
  const ir = multiInputLatchedVersion();
  for (const method of ['line', 'raw', 'capture', 'toString'])
    t.mock.method(CodeWriter.prototype, method, () => {
      throw new Error('A retired complete emitter was reached by the multi-input native path');
    });
  const browser = await chromium.launch({ executablePath: process.env.PUI_CHROMIUM_EXECUTABLE });
  t.after(() => browser.close());
  for (const [target, emit] of Object.entries(modernTargets))
    await t.test(target, async () => {
      const unit = analyzeComponent(ir, target);
      assert.equal(unit.bodies.get(ir.id).localOnly, false);
      assert.equal(supportsLocalModule(unit), true);
      const generated = emit(ir);
      assert.match(generated, /marker/);
      typecheckLatched(generated, target);
      const bundle = await bundleGenerated(target, generated, {
          mount: multiInputMount,
          client: multiInputClient,
          namespace: 'multi-input-latched',
        }),
        page = await browser.newPage(),
        errors = [];
      page.on('pageerror', (error) => errors.push(error.message));
      try {
        await page.addScriptTag({ content: bundle.outputFiles[0].text });
        assert.deepEqual(await page.evaluate(() => window.exerciseMultiInput()), {
          before: 'first',
          beforeAction: { status: 'committed', value: 'first' },
          after: 'second',
          afterAction: { status: 'committed', value: 'second' },
          count: 2,
          accepted: { status: 'committed' },
          retired: { status: 'disposed' },
        });
        assert.deepEqual(errors, []);
      } finally {
        await page.close();
      }
    });
});

test('native public transactions preserve activation, disabled state, class tokens, and root style', async (t) => {
  const ir = nativeControlCounter();
  for (const method of ['line', 'raw', 'capture', 'toString'])
    t.mock.method(CodeWriter.prototype, method, () => {
      throw new Error('A retired complete emitter was reached by the native control path');
    });
  const browser = await chromium.launch({ executablePath: process.env.PUI_CHROMIUM_EXECUTABLE });
  t.after(() => browser.close());
  for (const [target, emit] of Object.entries(modernTargets))
    await t.test(target, async () => {
      const unit = analyzeComponent(ir, target);
      assert.equal(unit.bodies.get(ir.id).localOnly, false);
      assert.equal(supportsLocalModule(unit), true);
      const generated = emit(ir);
      assert.match(generated, target === 'vue2' ? /\bon:/ : /onClick/);
      assert.match(generated, /class(?:Name)?/);
      const bundle = await bundleGenerated(target, generated, {
          mount: controlMount,
          client: controlClient,
          namespace: 'native-control',
        }),
        page = await browser.newPage(),
        errors = [];
      page.on('pageerror', (error) => errors.push(error.message));
      try {
        await page.addScriptTag({ content: bundle.outputFiles[0].text });
        const before = await page.evaluate(() => window.prepareNativeControls());
        await page.locator('button').click();
        await page.waitForTimeout(10);
        const activated = await page.evaluate(() => window.nativeControlState());
        await page.evaluate(async () => window.nativeControl.instance.update(true));
        const disabled = await page.evaluate(() => window.nativeControlState());
        await page.locator('button').click({ force: true });
        await page.waitForTimeout(10);
        const blocked = await page.evaluate(() => window.nativeControlState());
        await page.evaluate(() => window.nativeControl.instance.dispose());
        const retired = await page.evaluate(
          () => window.nativeControl.instance.handle.increment().status
        );
        assert.deepEqual(
          { before, activated, disabled: disabled.disabled, blocked: blocked.count, retired },
          {
            before: { count: 0, className: 'native-control', color: 'blue', disabled: false },
            activated: { count: 1, color: 'green', disabled: false },
            disabled: true,
            blocked: 1,
            retired: 'disposed',
          }
        );
        assert.deepEqual(errors, []);
      } finally {
        await page.close();
      }
    });
});

test('scalar public modules route view activation through the transaction owner', async (t) => {
  const ir = scalarActivationCounter();
  for (const method of ['line', 'raw', 'capture', 'toString'])
    t.mock.method(CodeWriter.prototype, method, () => {
      throw new Error('A retired complete emitter was reached by the scalar activation path');
    });
  const browser = await chromium.launch({ executablePath: process.env.PUI_CHROMIUM_EXECUTABLE });
  t.after(() => browser.close());
  for (const [target, emit] of Object.entries(modernTargets))
    await t.test(target, async () => {
      const unit = analyzeComponent(ir, target);
      assert.equal(unit.bodies.get(ir.id).localOnly, false);
      assert.equal(supportsLocalModule(unit), true);
      const generated = emit(ir);
      assert.match(generated, /dispatchAction/);
      const bundle = await bundleGenerated(target, generated, {
          mount: scalarActivationMount,
          client: scalarActivationClient,
          namespace: 'scalar-activation',
        }),
        page = await browser.newPage(),
        errors = [];
      page.on('pageerror', (error) => errors.push(error.message));
      try {
        await page.addScriptTag({ content: bundle.outputFiles[0].text });
        assert.deepEqual(await page.evaluate(() => window.exerciseScalarActivation()), {
          before: 0,
          after: 1,
        });
        assert.deepEqual(errors, []);
      } finally {
        await page.close();
      }
    });
});

test('native context consumers read and refresh an external provider', async (t) => {
  const ir = contextReader();
  for (const method of ['line', 'raw', 'capture', 'toString'])
    t.mock.method(CodeWriter.prototype, method, () => {
      throw new Error('A retired complete emitter was reached by the native context path');
    });
  const browser = await chromium.launch({ executablePath: process.env.PUI_CHROMIUM_EXECUTABLE });
  t.after(() => browser.close());
  for (const [target, emit] of Object.entries(modernTargets))
    await t.test(target, async () => {
      const unit = analyzeComponent(ir, target);
      assert.equal(unit.bodies.get(ir.id).localOnly, false);
      assert.equal(supportsLocalModule(unit), true);
      const generated = emit(ir);
      assert.match(generated, /LEVEL/);
      assert.match(
        generated,
        target === 'react'
          ? /useRequiredContext/
          : target === 'vue3'
            ? /requireProvider/
            : /missingProvider/
      );
      const bundle = await bundleGenerated(target, generated, {
          mount: contextReaderMount,
          client: contextReaderClient,
          namespace: 'context-reader',
        }),
        page = await browser.newPage(),
        errors = [];
      page.on('pageerror', (error) => errors.push(error.message));
      try {
        await page.addScriptTag({ content: bundle.outputFiles[0].text });
        assert.deepEqual(await page.evaluate(() => window.exerciseContextReader()), {
          before: 'first',
          after: 'second',
        });
        assert.deepEqual(errors, []);
      } finally {
        await page.close();
      }
    });
});

test('native context providers publish changing values through a slot', async (t) => {
  const ir = contextProvider();
  for (const method of ['line', 'raw', 'capture', 'toString'])
    t.mock.method(CodeWriter.prototype, method, () => {
      throw new Error('A retired complete emitter was reached by the native context provider path');
    });
  const browser = await chromium.launch({ executablePath: process.env.PUI_CHROMIUM_EXECUTABLE });
  t.after(() => browser.close());
  for (const [target, emit] of Object.entries(modernTargets))
    await t.test(target, async () => {
      const unit = analyzeComponent(ir, target);
      assert.equal(unit.bodies.get(ir.id).localOnly, false);
      assert.equal(supportsLocalModule(unit), true);
      const generated = emit(ir);
      assert.match(generated, /LEVEL/);
      assert.match(generated, target === 'react' ? /useProvidedContext/ : /provide/);
      const bundle = await bundleGenerated(target, generated, {
          mount: contextProviderMount,
          client: contextProviderClient,
          namespace: 'context-provider',
        }),
        page = await browser.newPage(),
        errors = [];
      page.on('pageerror', (error) => errors.push(error.message));
      try {
        await page.addScriptTag({ content: bundle.outputFiles[0].text });
        assert.deepEqual(await page.evaluate(() => window.exerciseContextProvider()), {
          before: 'first',
          after: 'second',
        });
        assert.deepEqual(errors, []);
      } finally {
        await page.close();
      }
    });
});

test('native context provider admission rejects extra props and keys', () => {
  for (const target of Object.keys(modernTargets)) {
    const extraProp = contextProvider();
    extraProp.props = [
      ...extraProp.props,
      { id: 'other', name: 'other', type: 'text', source: extraProp.source },
    ];
    assert.equal(supportsLocalModule(analyzeComponent(extraProp, target)), false, `${target} prop`);

    const extraKey = contextProvider();
    extraKey.keys = [
      ...extraKey.keys,
      {
        binding: { ...extraKey.keys[0].binding, id: 'otherKey', name: 'OTHER' },
        debugName: 'other',
      },
    ];
    assert.equal(supportsLocalModule(analyzeComponent(extraKey, target)), false, `${target} key`);
  }
});

test('native lifecycle actions run on mount and dispose', async (t) => {
  const ir = lifecycleCounter(),
    browser = await chromium.launch({ executablePath: process.env.PUI_CHROMIUM_EXECUTABLE });
  t.after(() => browser.close());
  for (const runtime of ['react', 'vue3'])
    await t.test(runtime, async () => {
      const generated = modernTargets[runtime](ir);
      assert.equal(supportsLocalModule(analyzeComponent(ir, runtime)), true);
      assert.match(generated, runtime === 'react' ? /useEffect/ : /onMounted/);
      const bundle = await bundleGenerated(runtime, generated, {
          mount: lifecycleMount,
          client: lifecycleClient,
          namespace: `lifecycle-${runtime}`,
        }),
        page = await browser.newPage(),
        errors = [];
      page.on('pageerror', (error) => errors.push(error.message));
      try {
        await page.addScriptTag({ content: bundle.outputFiles[0].text });
        assert.deepEqual(await page.evaluate(() => window.exerciseLifecycle()), {
          before: 'mounted',
          events: ['ended'],
        });
        assert.deepEqual(errors, []);
      } finally {
        await page.close();
      }
    });
});

test('native task continuation publishes and retires with its owner', async (t) => {
  const ir = nativeTaskCounter(),
    browser = await chromium.launch({ executablePath: process.env.PUI_CHROMIUM_EXECUTABLE });
  t.after(() => browser.close());
  for (const runtime of ['react', 'vue3'])
    await t.test(runtime, async () => {
      const generated = modernTargets[runtime](ir);
      assert.equal(supportsLocalModule(analyzeComponent(ir, runtime)), true);
      assert.match(generated, /OwnedTaskGroup/);
      assert.match(generated, /ownedDelay/);
      const bundle = await bundleGenerated(runtime, generated, {
          mount: taskMount,
          client: taskClient,
          namespace: `native-task-${runtime}`,
        }),
        page = await browser.newPage(),
        errors = [];
      page.on('pageerror', (error) => errors.push(error.message));
      try {
        await page.addScriptTag({ content: bundle.outputFiles[0].text });
        assert.deepEqual(await page.evaluate(() => window.exerciseNativeTask()), {
          done: 'done',
          events: ['done'],
          retiredEvents: [],
        });
        assert.deepEqual(errors, []);
      } finally {
        await page.close();
      }
    });
});

test('native task continuations carry typed parameters and results', async (t) => {
  const ir = nativeTaskResult(),
    unsupported = nativeTaskResult(),
    browser = await chromium.launch({ executablePath: process.env.PUI_CHROMIUM_EXECUTABLE });
  unsupported.behaviors.find((fn) => fn.binding.id === 'load').body = [
    {
      kind: 'if',
      test: { kind: 'lit', value: { kind: 'bool', value: true } },
      then: [],
      else: [],
      source: unsupported.source,
    },
    ...unsupported.behaviors.find((fn) => fn.binding.id === 'load').body,
  ];
  t.after(() => browser.close());
  for (const runtime of ['react', 'vue3'])
    await t.test(runtime, async () => {
      const generated = modernTargets[runtime](ir);
      assert.equal(supportsLocalModule(analyzeComponent(ir, runtime)), true);
      assert.equal(supportsLocalModule(analyzeComponent(unsupported, runtime)), false);
      assert.match(generated, /TaskExit<[^>]+, number>/);
      const bundle = await bundleGenerated(runtime, generated, {
          mount: typedTaskMount,
          client: typedTaskClient,
          namespace: `native-task-result-${runtime}`,
        }),
        page = await browser.newPage(),
        errors = [];
      page.on('pageerror', (error) => errors.push(error.message));
      try {
        await page.addScriptTag({ content: bundle.outputFiles[0].text });
        assert.deepEqual(await page.evaluate(() => window.exerciseTypedNativeTask()), {
          done: 'done',
          events: [7],
        });
        assert.deepEqual(errors, []);
      } finally {
        await page.close();
      }
    });
});

test('native tasks resume across sequential awaits and supersede stale work', async (t) => {
  const ir = nativeTaskMultiAwait(),
    browser = await chromium.launch({ executablePath: process.env.PUI_CHROMIUM_EXECUTABLE });
  t.after(() => browser.close());
  for (const runtime of ['react', 'vue3'])
    await t.test(runtime, async () => {
      const generated = modernTargets[runtime](ir);
      assert.equal(supportsLocalModule(analyzeComponent(ir, runtime)), true);
      assert.ok((generated.match(/\.await\(/g) ?? []).length >= 2);
      const bundle = await bundleGenerated(runtime, generated, {
          mount: multiTaskMount,
          client: multiTaskClient,
          namespace: `native-task-multi-${runtime}`,
        }),
        page = await browser.newPage(),
        errors = [];
      page.on('pageerror', (error) => errors.push(error.message));
      try {
        await page.addScriptTag({ content: bundle.outputFiles[0].text });
        assert.deepEqual(await page.evaluate(() => window.exerciseMultiNativeTask()), {
          done: 'done',
          events: [7, 8],
          retiredEvents: [],
        });
        assert.deepEqual(errors, []);
      } finally {
        await page.close();
      }
    });
});

test('React earlier floors preserve native Context provider updates', async (t) => {
  const ir = contextProvider(),
    browser = await chromium.launch({ executablePath: process.env.PUI_CHROMIUM_EXECUTABLE });
  t.after(() => browser.close());
  for (const minimumReact of ['18.3', '19.1'])
    await t.test(minimumReact, async () => {
      const generated = emitReact(ir, { minimumReact });
      assert.match(generated, /useProvidedContext/);
      assert.equal(supportsLocalModule(analyzeComponent(ir, 'react')), true);
      const bundle = await bundleGenerated('react', generated, {
          mount: contextProviderMount,
          client: contextProviderClient,
          namespace: `context-provider-react-${minimumReact}`,
        }),
        page = await browser.newPage(),
        errors = [];
      page.on('pageerror', (error) => errors.push(error.message));
      try {
        await page.addScriptTag({ content: bundle.outputFiles[0].text });
        assert.deepEqual(await page.evaluate(() => window.exerciseContextProvider()), {
          before: 'first',
          after: 'second',
        });
        assert.deepEqual(errors, []);
      } finally {
        await page.close();
      }
    });
});

test('React earlier floors retain the legacy lease and handle ABI', async (t) => {
  const browser = await chromium.launch({ executablePath: process.env.PUI_CHROMIUM_EXECUTABLE });
  t.after(() => browser.close());
  for (const minimumReact of ['18.3', '19.1'])
    await t.test(minimumReact, async () => {
      const generated = emitReact(scalarPublicValues(), { minimumReact });
      assert.match(generated, /@proto\.ui\/compiler\/support\/react\/earlier/);
      assert.doesNotMatch(generated, /@proto\.ui\/compiler\/support\/react\/retained/);
      typecheckScalar(generated, 'react');
      const bundle = await bundleScalar('react', generated),
        page = await browser.newPage(),
        errors = [];
      page.on('pageerror', (error) => errors.push(error.message));
      try {
        await page.addScriptTag({ content: bundle.outputFiles[0].text });
        assert.deepEqual(await page.evaluate(() => window.exerciseScalarPublicValues()), {
          initial: 0,
          result: { status: 'committed', value: 2 },
          current: 2,
          invalid: 'invalid-host-value',
          retired: { status: 'disposed' },
          text: 'ready',
        });
        assert.deepEqual(errors, []);
      } finally {
        await page.close();
      }
    });
});

test('Vue2 public disposal avoids a normalized input name collision', async (t) => {
  const ir = latchedVersion();
  ir.props[0] = { ...ir.props[0], name: 'puiDispose' };
  const generated = emitVue2(ir);
  assert.match(generated, /puiDispose_2/);
  typecheckLatched(generated, 'vue2');
  const browser = await chromium.launch({ executablePath: process.env.PUI_CHROMIUM_EXECUTABLE });
  t.after(() => browser.close());
  const bundle = await bundleGenerated('vue2', generated, {
      mount: {
        vue2: `import Vue from 'vue';
          function mount() { const host = document.body.appendChild(document.createElement('main'));
            const vm = new Vue({ render: h => h(LatchedVersion, { ref: 'probe', props: { puiDispose: 2 } }) }).$mount();
            host.append(vm.$el);
            return { handle: vm.$refs.probe.handle, dispose() { vm.$destroy(); host.remove(); } }; }`,
      },
      client: `import { LatchedVersion } from 'generated:LatchedVersion';
        window.exerciseVue2DisposeCollision = () => { const instance = mount(), handle = instance.handle;
          const before = handle.count; instance.dispose(); return { before, retired: handle.verify(2) }; };`,
      namespace: 'vue2-dispose-collision',
    }),
    page = await browser.newPage(),
    errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  try {
    await page.addScriptTag({ content: bundle.outputFiles[0].text });
    assert.deepEqual(await page.evaluate(() => window.exerciseVue2DisposeCollision()), {
      before: 2,
      retired: { status: 'disposed' },
    });
    assert.deepEqual(errors, []);
  } finally {
    await page.close();
  }
});
