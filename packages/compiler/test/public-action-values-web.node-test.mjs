import { confirmedLifecycleCounter } from './fixtures/native-lifecycle.mjs';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
import { chromium } from 'playwright-core';
import { typecheckNativeModule } from './fixtures/typecheck-native.mjs';
import { emitFlutter } from '../src/targets/flutter.ts';
import { emitGpui } from '../src/targets/gpui.ts';
import { emitReact } from '../src/targets/react.ts';
import { emitVue2 } from '../src/targets/vue2.ts';
import { emitVue3 } from '../src/targets/vue3.ts';
import { emitWebComponents } from '../src/targets/web-components.ts';
import { analyzeComponent } from '../src/middle.ts';
import { localModuleBlocker } from '../src/targets/typescript-admission.ts';
import { authoredFlutterCompositeSource } from './fixtures/authoring-source.mjs';
import { returnedValues, scalarPublicValues } from './fixtures/public-action-values.mjs';
import { readBaseline } from './golden/archive.mjs';
import { lowerReference } from './reference/lower.mjs';
import {
  contextProvider,
  contextReader,
  dynamicSelection,
  lifecycleCounter,
  nativeTaskCounter,
  nativeTaskMultiAwait,
  nativeTaskResult,
  latchedVersion,
  localCounter,
  passiveSelection,
  resumedFailure,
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
  react: (ir, options) => emitReact(ir, { minimumReact: '19.2', ...options }),
  vue2: emitVue2,
  vue3: emitVue3,
};

function typecheck(generated, target) {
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
    const abortResult = instance.abort();
    if (abortResult.status === 'queued') abortResult.completion.then(result => {
      if (result.status === 'committed') { const value: number = result.value; }
      if (result.status === 'failed') {
        const file: string = result.source.file;
        // @ts-expect-error failed numeric completions have no value
        result.value;
      }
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
  typecheckNativeModule(generated + consumer, target);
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
    const events = []; let queued, queuedAbort, nested, sibling;
    const instance = mount(old => {
      events.push({ old, current: instance.handle.current });
      if (events.length === 1) {
        queued = instance.handle.announce(10);
        queuedAbort = instance.handle.abort();
        sibling = instance.handle.increment(100);
      } else if (events.length === 2) nested = instance.handle.increment(1000);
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
      if (![queued, queuedAbort, sibling, nested].every(item => item?.status === 'queued')) throw new Error('Nested public actions did not queue.');
      const [completed, aborted, third, fourth] = await Promise.all([queued, queuedAbort, sibling, nested].map(item => item.completion));
      const afterQueue = handle.current;
      const failed = handle.abort(), current = handle.current, idle = handle.idle();
      instance.dispose(); await new Promise(resolve => setTimeout(resolve, 0));
      const retired = handle.increment('bad');
      return {
        domain, initial, detailed, brief, text, announced, completed, third, fourth, events, afterQueue, current,
        aborted: { ...aborted, hasValue: Object.hasOwn(aborted, 'value') },
        failed: { ...failed, hasValue: Object.hasOwn(failed, 'value') },
        idle: { status: idle.status, hasValue: Object.hasOwn(idle, 'value') },
        retired: { status: retired.status, hasValue: Object.hasOwn(retired, 'value') },
      };
    } finally { instance.dispose(); }
  };
`;

function typecheckScalar(generated, target) {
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
  typecheckNativeModule(generated + consumer, target);
}

function typecheckLatched(generated, target) {
  const consumer = `
    declare const instance: LatchedVersionHandle;
    const result = instance.verify(2);
    if (result.status === 'committed') { const status: 'committed' = result.status; }
    // @ts-expect-error latched verification requires a number
    instance.verify('bad');
    const current: number = instance.count;
  `;
  typecheckNativeModule(generated + consumer, target);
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
      const root = createRoot(host), styleProjection = projection => ({ color: Object.isFrozen(projection) && projection.count === 2 ? 'red' : 'blue' });
      flushSync(() => root.render(createElement(LatchedVersion, { ref, initial: 2, styleProjection })));
      return { host, handle: ref.current, dispose() { flushSync(() => root.unmount()); host.remove(); } }; }`,
  vue3: `import { createApp, h, ref } from 'vue';
    function mount() { const host = document.body.appendChild(document.createElement('main')), handle = ref();
      const styleProjection = projection => ({ color: Object.isFrozen(projection) && projection.count === 2 ? 'red' : 'blue' });
      const app = createApp({ render: () => h(LatchedVersion, { ref: handle, initial: 2, styleProjection }) }); app.mount(host);
      return { host, handle: handle.value, dispose() { app.unmount(); host.remove(); } }; }`,
  vue2: `import Vue from 'vue';
    function mount() { const host = document.body.appendChild(document.createElement('main'));
      const styleProjection = projection => ({ color: Object.isFrozen(projection) && projection.count === 2 ? 'red' : 'blue' });
      const vm = new Vue({ render: h => h(LatchedVersion, { ref: 'probe', props: { initial: 2, styleProjection } }) }).$mount(); host.append(vm.$el);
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
      const root = createRoot(host), styleProjection = projection => ({ color: Object.isFrozen(projection) && projection.count === 2 ? 'red' : 'blue' });
      const render = (marker, initial) => flushSync(() => root.render(createElement(LatchedVersion, { ref, initial, marker, styleProjection })));
      render('first', 2);
      return { host, handle: ref.current, update(value) { render(value, 99); }, dispose() { flushSync(() => root.unmount()); host.remove(); } }; }`,
  vue3: `import { createApp, h, nextTick, ref } from 'vue';
    function mount() { const host = document.body.appendChild(document.createElement('main')), handle = ref(), marker = ref('first'), initial = ref(2);
      const styleProjection = projection => ({ color: Object.isFrozen(projection) && projection.count === 2 ? 'red' : 'blue' });
      const app = createApp({ setup: () => () => h(LatchedVersion, { ref: handle, initial: initial.value, marker: marker.value, styleProjection }) }); app.mount(host);
      return { host, handle: handle.value, update(value) { marker.value = value; initial.value = 99; return nextTick(); }, dispose() { app.unmount(); host.remove(); } }; }`,
  vue2: `import Vue from 'vue';
    function mount() { const host = document.body.appendChild(document.createElement('main'));
      const styleProjection = projection => ({ color: Object.isFrozen(projection) && projection.count === 2 ? 'red' : 'blue' });
      const vm = new Vue({ data: () => ({ marker: 'first', initial: 2 }), render(h) { return h(LatchedVersion, { ref: 'probe', props: { initial: this.initial, marker: this.marker, styleProjection } }); } }).$mount(); host.append(vm.$el);
      return { host, handle: vm.$refs.probe.handle, update(value) { vm.marker = value; vm.initial = 99; return vm.$nextTick(); }, dispose() { vm.$destroy(); host.remove(); } }; }`,
};

const multiInputClient = `import { LatchedVersion } from 'generated:LatchedVersion';
  window.exerciseMultiInput = async () => {
    const instance = mount(), handle = instance.handle;
    try {
      const read = () => ({ count: handle.count, marker: handle.marker, action: handle.readMarker(), accepted: handle.verify(2) });
      const before = read();
      await instance.update('second');
      const after = read(), rejected = handle.verify(99);
      instance.dispose();
      return { before, after, rejected, retired: handle.readMarker(), retiredVerify: handle.verify(2) };
    } finally { instance.dispose(); }
  };
`;

const controlMount = {
  react: `import { createElement, createRef } from 'react';
    import { createRoot } from 'react-dom/client'; import { flushSync } from 'react-dom';
    function mount() { const host = document.body.appendChild(document.createElement('main')), ref = createRef();
      const root = createRoot(host), styleProjection = projection => ({ color: projection.count ? 'green' : 'blue' });
      const render = disabled => flushSync(() => root.render(createElement(NativeControlCounter, { ref, initial: 0, disabled, styleProjection })));
      render(false);
      return { host, handle: ref.current, update(value) { render(value); }, dispose() { flushSync(() => root.unmount()); host.remove(); } }; }`,
  vue3: `import { createApp, h, nextTick, ref } from 'vue';
    function mount() { const host = document.body.appendChild(document.createElement('main')), handle = ref(), disabled = ref(false);
      const styleProjection = projection => ({ color: projection.count ? 'green' : 'blue' });
      const app = createApp({ setup: () => () => h(NativeControlCounter, { ref: handle, initial: 0, disabled: disabled.value, styleProjection }) }); app.mount(host);
      return { host, handle: handle.value, update(value) { disabled.value = value; return nextTick(); }, dispose() { app.unmount(); host.remove(); } }; }`,
  vue2: `import Vue from 'vue';
    function mount() { const host = document.body.appendChild(document.createElement('main'));
      const styleProjection = projection => ({ color: projection.count ? 'green' : 'blue' });
      const vm = new Vue({ data: () => ({ disabled: false }), render(h) { return h(NativeControlCounter, { ref: 'probe', props: { initial: 0, disabled: this.disabled, styleProjection } }); } }).$mount(); host.append(vm.$el);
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
  vue2: `import Vue from 'vue';
    function mount(onEnded) { const host = document.body.appendChild(document.createElement('main'));
      const vm = new Vue({render: h => h(LifecycleCounter,{on:{ended:onEnded}})}).$mount(); host.append(vm.$el);
      return {host,dispose(){vm.$destroy();host.remove();}}; }`,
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
  vue2: `import Vue from 'vue';
    function mount(onFinished) { const vm = new NativeTaskCounter();vm.$on('finished', onFinished);vm.$mount();document.body.append(vm.$el);
      return {host:vm.$el,start(){vm.$el.click();},dispose(){vm.$destroy();vm.$el.remove();}}; }`,
  react: `import { createElement } from 'react';
    import { createRoot } from 'react-dom/client'; import { flushSync } from 'react-dom';
    function mount(onFinished) { const host = document.body.appendChild(document.createElement('main')), root = createRoot(host);
      flushSync(() => root.render(createElement(NativeTaskCounter, { onFinished }))); return { host, start() { host.querySelector('button').click(); }, dispose() { flushSync(() => root.unmount()); host.remove(); } }; }`,
  vue3: `import { createApp, h } from 'vue';
    function mount(onFinished) { const host = document.body.appendChild(document.createElement('main'));
      const app = createApp({ render: () => h(NativeTaskCounter, { onFinished }) }); app.mount(host);
      return { host, start() { host.querySelector('button').click(); }, dispose() { app.unmount(); host.remove(); } }; }`,
};

async function exerciseTask(browser, runtime, generated, name, expected, supersede = false) {
  const client = `import { ${name} as NativeTaskCounter } from 'generated:${name}';
    const events = [], retiredEvents = [], instance = mount(value => events.push(value));
    window.task = {
      events, retiredEvents,
      start: instance.start,
      text: () => instance.host.textContent,
      retire() {
        instance.dispose();
        const retired = mount(value => retiredEvents.push(value));
        retired.start(); retired.dispose();
      },
    };`;
  const bundle = await bundleGenerated(runtime, generated, {
    mount: taskMount,
    client,
    namespace: `native-task-${runtime}`,
  });
  const page = await browser.newPage(),
    errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  try {
    await page.clock.install({ time: new Date('2025-01-01T00:00:00Z') });
    await page.clock.pauseAt(new Date('2025-01-01T00:01:00Z'));
    await page.addScriptTag({ content: bundle.outputFiles[0].text });
    await page.evaluate((twice) => {
      window.task.start();
      if (twice) window.task.start();
    }, supersede);
    await page.clock.runFor(25);
    // A signal can precede React's physical commit even after the delay has expired.
    await page.waitForFunction(() => window.task.text() === 'done', null, {
      polling: 10,
      timeout: 2000,
    });
    assert.deepEqual(await page.evaluate(() => window.task.events), expected);
    await page.evaluate(() => window.task.retire());
    await page.clock.runFor(25);
    assert.deepEqual(await page.evaluate(() => window.task.retiredEvents), []);
    assert.deepEqual(errors, []);
  } finally {
    await page.close();
  }
}

async function bundleGenerated(
  target,
  generated,
  { mount, client, namespace, keyedLoader, development = false }
) {
  return build({
    stdin: { contents: mount[target] + client, resolveDir: compiler },
    bundle: true,
    write: false,
    define: {
      'process.env.NODE_ENV': development ? '"development"' : '"production"',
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
          if (keyedLoader) {
            const filter = /^\.\/keyed-loader$/;
            builder.onResolve({ filter }, ({ path }) => ({ path, namespace }));
            builder.onLoad({ filter, namespace }, () => ({ contents: keyedLoader }));
          }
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
      const generated = emit(ir);
      t.mock.restoreAll();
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
          third: { status: 'committed', value: 113 },
          fourth: { status: 'committed', value: 1113 },
          events: [
            { old: 1, current: 3 },
            { old: 3, current: 13 },
          ],
          afterQueue: 1113,
          current: 1113,
          aborted: { status: 'failed', reason: 'aborted', source, hasValue: false },
          failed: { status: 'failed', reason: 'aborted', source, hasValue: false },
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
  const browser = await chromium.launch({ executablePath: process.env.PUI_CHROMIUM_EXECUTABLE });
  t.after(() => browser.close());
  for (const [target, emit] of Object.entries(modernTargets))
    await t.test(target, async () => {
      const unit = analyzeComponent(ir, target);
      assert.equal(unit.bodies.get(ir.id).localOnly, false);
      assert.equal(localModuleBlocker(analyzeComponent(complex, target)), undefined);
      const generated = emit(ir);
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
  const browser = await chromium.launch({ executablePath: process.env.PUI_CHROMIUM_EXECUTABLE });
  t.after(() => browser.close());
  for (const [target, emit] of Object.entries(modernTargets))
    await t.test(target, async () => {
      const unit = analyzeComponent(ir, target);
      assert.equal(unit.bodies.get(ir.id).localOnly, false);
      assert.equal(localModuleBlocker(unit), undefined);
      const generated = emit(ir);
      assert.match(generated, /LatchedVersionHandle/);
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
  const reference = lowerReference(ir)({ props: { initial: 2, marker: 'first' } });
  const { handle } = reference;
  const read = () => ({
    count: handle.count,
    marker: handle.marker,
    action: handle.readMarker(),
    accepted: handle.verify(2),
  });
  const before = read();
  reference.updateProps({ initial: 99, marker: 'second' });
  const after = read(),
    rejected = handle.verify(99);
  reference.dispose();
  const expected = {
    before,
    after,
    rejected,
    retired: handle.readMarker(),
    retiredVerify: handle.verify(2),
  };
  assert.deepEqual(expected, {
    before: {
      count: 2,
      marker: 'first',
      action: { status: 'committed', value: 'first' },
      accepted: { status: 'committed' },
    },
    after: {
      count: 2,
      marker: 'second',
      action: { status: 'committed', value: 'second' },
      accepted: { status: 'committed' },
    },
    rejected: { status: 'failed', reason: 'stale', source: ir.source },
    retired: { status: 'disposed' },
    retiredVerify: { status: 'disposed' },
  });
  const browser = await chromium.launch({ executablePath: process.env.PUI_CHROMIUM_EXECUTABLE });
  t.after(() => browser.close());
  for (const [target, emit] of Object.entries(modernTargets))
    await t.test(target, async () => {
      const unit = analyzeComponent(ir, target);
      assert.equal(unit.bodies.get(ir.id).localOnly, false);
      assert.equal(localModuleBlocker(unit), undefined);
      const generated = emit(ir);
      assert.match(generated, /marker/);
      typecheckLatched(generated, target);
      async function exercise(source) {
        const bundle = await bundleGenerated(target, source, {
          mount: multiInputMount,
          client: multiInputClient,
          namespace: 'multi-input-latched',
        });
        const page = await browser.newPage(),
          errors = [];
        page.on('pageerror', (error) => errors.push(error.message));
        try {
          await page.addScriptTag({ content: bundle.outputFiles[0].text });
          const result = await page.evaluate(() => window.exerciseMultiInput());
          assert.deepEqual(errors, []);
          return result;
        } finally {
          await page.close();
        }
      }
      assert.deepEqual(await exercise(generated), expected);
      const mutated = generated.replace(/\breturn\s+[\w$.()]+\.marker\b/, 'return "first"');
      assert.notEqual(
        mutated,
        generated,
        `${target} marker read mutation missed the generated getter`
      );
      const stale = await exercise(mutated);
      assert.notEqual(stale.after.marker, expected.after.marker);
      assert.deepEqual(stale, { ...expected, after: { ...after, marker: 'first' } });
    });
});

test('passive state keeps its initial prop while the view reads live input', async (t) => {
  const ir = passiveSelection(),
    [initial, label] = ir.behaviors,
    selection = { kind: 'prop', id: 'selection' };
  delete ir.controlled;
  ir.types = [];
  delete ir.props[0].controlMode;
  ir.props[0].type = 'text';
  initial.dependencies = ['selection'];
  initial.body[0].value = selection;
  const concat = (left, right) => ({ kind: 'bin', op: 'concat', left, right });
  label.dependencies = ['accepted', 'selection'];
  label.body[0].value = concat(
    concat(label.body[0].value, { kind: 'lit', value: { kind: 'text', value: ':' } }),
    selection
  );
  const events = [],
    reference = lowerReference(ir)({
      props: { selection: 'A' },
      listeners: { request: (value) => events.push(value) },
    });
  const text = [reference.text];
  reference.updateProps({ selection: 'B' });
  text.push(reference.text);
  reference.dispose();
  assert.deepEqual({ text, events }, { text: ['A:A', 'A:B'], events: [] });

  const mount = {
    react: `import { createElement } from 'react'; import { createRoot } from 'react-dom/client'; import { flushSync } from 'react-dom';
      function mount(host, request, errors) {
        const root = createRoot(host, { onUncaughtError: e => errors.push([e.code, e.origin]) });
        const update = (selection, onRequest = request) => flushSync(() => root.render(createElement(PassiveSelection, { selection, onRequest })));
        update('A');
        return { update, invalid() { update('B', 42); update(0, 42); }, dispose: () => root.unmount() };
      }`,
    vue2: `import Vue from 'vue';
      function mount(host, request) {
        const vm = new Vue({ data: () => ({ selection: 'A' }), render(h) {
          return h(PassiveSelection, { props: { selection: this.selection }, on: { request } });
        }}).$mount(); host.append(vm.$el);
        return { update(value) { vm.selection = value; return vm.$nextTick(); }, dispose: () => vm.$destroy() };
      }`,
    vue3: `import { createApp, h, nextTick, ref } from 'vue';
      function mount(host, onRequest) {
        const selection = ref('A'), app = createApp({ render: () => h(PassiveSelection, { selection: selection.value, onRequest }) });
        app.mount(host);
        return { update(value) { selection.value = value; return nextTick(); }, dispose: () => app.unmount() };
      }`,
  };
  const client = `import { PassiveSelection } from 'generated:PassiveSelection';
    window.exercise = async () => {
      const host = document.body.appendChild(document.createElement('main')), events = [], errors = [];
      const probe = mount(host, value => events.push(value), errors), text = [host.textContent];
      await probe.update('B'); text.push(host.textContent);
      probe.invalid?.(); probe.dispose();
      return { text, events, errors };
    };`;
  const browser = await chromium.launch({ executablePath: process.env.PUI_CHROMIUM_EXECUTABLE });
  t.after(() => browser.close());
  for (const [target, emit] of Object.entries(modernTargets))
    await t.test(target, async () => {
      const generated = emit(ir);
      typecheckNativeModule(generated, target);
      async function exercise(source) {
        const bundle = await bundleGenerated(target, source, {
          mount,
          client,
          namespace: 'passive',
        });
        const page = await browser.newPage(),
          pageErrors = [];
        page.on('pageerror', (error) => pageErrors.push(error.message));
        try {
          await page.addScriptTag({ content: bundle.outputFiles[0].text });
          const trace = await page.evaluate(() => window.exercise());
          assert.deepEqual(pageErrors, []);
          return trace;
        } finally {
          await page.close();
        }
      }
      const errors =
        target === 'react'
          ? [
              ['invalid-host-value', 'PassiveSelection.onRequest'],
              ['invalid-host-value', 'PassiveSelection.selection'],
            ]
          : [];
      assert.deepEqual(await exercise(generated), { text, events, errors });
      // Substitute the captured operand for the live read only in the emitted label.
      const stale = generated.replace(/\b([\w$]+)( \+ ":" \+ )[\w$]+/, '$1$2$1');
      assert.notEqual(stale, generated);
      assert.deepEqual(await exercise(stale), { text: ['A:A', 'A:A'], events, errors });
    });
});

function fixedSelection() {
  const ir = dynamicSelection(),
    { source } = ir,
    dependencies = ['selection', 'accepted'];
  return {
    ...ir,
    props: ir.props.map((prop) => ({ ...prop, controlMode: 'fixed-instance' })),
    controlled: ir.controlled.map(({ prop, signal, source }) => ({ prop, signal, source })),
    behaviors: ir.behaviors.map((behavior) => {
      if (behavior.binding.id === 'choose') return { ...behavior, dependencies };
      if (behavior.binding.id !== 'label') return behavior;
      return {
        ...behavior,
        dependencies,
        body: [
          {
            kind: 'match',
            mode: 'presence',
            value: { kind: 'prop', id: 'selection' },
            cases: [
              {
                tag: 'present',
                binding: { id: 'supplied', name: 'supplied', type: 'text', source },
                body: [{ kind: 'return', value: { kind: 'ref', id: 'supplied' }, source }],
              },
              { tag: 'omitted', body: behavior.body },
            ],
            source,
          },
        ],
      };
    }),
  };
}

const selectionMount = {
  react: `import { createElement, createRef } from 'react';
    import { createRoot } from 'react-dom/client'; import { flushSync } from 'react-dom';
    function mount(host, initial, request) {
      const root = createRoot(host), ref = createRef();
      const update = (selection, onRequest) => flushSync(() => root.render(createElement(DynamicSelection,
        selection === undefined ? { ref, onRequest } : { ref, selection, onRequest })));
      update(initial, request);
      return { current: () => ref.current, update, dispose: () => flushSync(() => root.unmount()) };
    }`,
  vue2: `import Vue from 'vue';
    function mount(host, initial, request) {
      const vm = new Vue({ data: () => ({ selection: initial, request }), render(h) {
        return h(DynamicSelection, { ref: 'probe', model: { value: this.selection, callback: this.request } });
      }}).$mount();
      host.append(vm.$el);
      const { prop, event } = vm.$refs.probe.$options.model;
      return { model: { prop, event }, current: () => vm.$refs.probe.handle, dispose: () => vm.$destroy(),
        update(value, listener) { vm.selection = value; vm.request = listener; return vm.$nextTick(); } };
    }`,
  vue3: `import { createApp, h, nextTick, shallowRef } from 'vue';
    function mount(host, initial, request, updateSelection) {
      const ref = shallowRef(), props = shallowRef();
      function update(selection, onRequest, onUpdate) {
        props.value = { ref, selection, onRequest, 'onUpdate:selection': onUpdate };
        return nextTick();
      }
      update(initial, request, updateSelection);
      const app = createApp({ render: () => h(DynamicSelection, props.value) });
      app.mount(host);
      return { current: () => ref.value, update, dispose: () => app.unmount() };
    }`,
};

const selectionClient = `import { DynamicSelection } from 'generated:DynamicSelection';
  const diagnostics = [], report = console.error;
  console.error = (error, ...args) => {
    diagnostics.push([error?.code, error?.origin]);
    report(error, ...args);
  };
  window.mountSelection = (...args) => {
    const host = document.body.appendChild(document.createElement('main'));
    return { diagnostics, text: () => host.querySelector('span').textContent, ...mount(host, ...args) };
  };`;

async function selectionTrace({ runs, rejectAt }, mount = window.mountSelection) {
  async function run(values) {
    const events = [],
      steps = [];
    const listen = (step, name) => (value) => events.push([step, name, value, handle.current]);
    const listeners = (i) => [listen(i, 'request'), listen(i, 'update:selection')];
    const probe = mount(values[0], ...listeners(0)),
      handle = probe.current();
    for (let i = 0; i < values.length; i++) {
      if (i) await probe.update(values[i], ...listeners(i));
      const current = handle.current,
        chosen = handle.choose(`candidate-${i}`),
        discarded = handle.discard();
      await Promise.resolve();
      steps.push({
        retained: probe.current() === handle,
        current,
        chosen,
        discarded,
        after: handle.current,
        text: probe.text(),
        events: events.splice(0),
        diagnostics: probe.diagnostics?.splice(0) ?? [],
      });
    }
    probe.dispose();
    return {
      model: probe.model,
      steps,
      retired: [handle.choose('late'), handle.discard()],
      events,
    };
  }
  const traces = [];
  for (const values of runs) traces.push(await run(values));
  return traces;
}

test('dynamic selection retains owner values across requests, failures and omission', (t) =>
  checkSelection(t, dynamicSelection(), {
    runs: [[undefined, 'accepted', undefined, '', undefined, 'again'], ['supplied']],
    accepted: [['initial', 'accepted', 'accepted', '', '', 'again'], ['supplied']],
  }));

test('fixed selection rejects presence changes and recovers on the same handle', (t) =>
  checkSelection(t, fixedSelection(), {
    runs: [
      ['supplied', '', undefined, 'again'],
      [undefined, undefined, 'unexpected', undefined],
    ],
    rejectAt: 2,
    accepted: [
      ['supplied', '', '', 'again'],
      ['initial', 'initial', 'initial', 'initial'],
    ],
  }));

async function checkSelection(t, ir, { runs, accepted, rejectAt }) {
  const create = lowerReference(ir),
    fixed = ir.props[0].controlMode === 'fixed-instance';
  const reference = await selectionTrace({ runs, rejectAt }, (selection, request) => {
    const listeners = { request };
    const instance = create({ props: { selection }, listeners });
    return {
      current: () => instance.handle,
      text: () => instance.text,
      update(value, listener) {
        if (fixed && (value === undefined) !== (selection === undefined)) {
          const before = instance.handle.current,
            text = instance.text;
          assert.throws(() => instance.updateProps({ selection: value }), TypeError);
          assert.equal(instance.handle.current, before);
          assert.equal(instance.text, text);
          return;
        }
        listeners.request = listener;
        instance.updateProps({ selection: value });
      },
      dispose: instance.dispose,
    };
  });
  function expected(target, values = accepted) {
    const disposed = { status: 'disposed' };
    // Vue listeners are native event channels. React validates callback props as part of the candidate.
    const callback = (i) =>
      i === rejectAt && values === accepted && (target === 'reference' || target === 'react')
        ? i - 1
        : i;
    return values.map((run) => ({
      model: target === 'vue2' ? { prop: 'selection', event: 'request' } : undefined,
      steps: run.map((current, i) => ({
        retained: true,
        current,
        after: current,
        text: current,
        chosen: { status: 'committed', value: current },
        discarded: { status: 'failed', reason: 'selection-refused', source: ir.source },
        diagnostics:
          target !== 'reference' && i === rejectAt && values === accepted
            ? [['invalid-host-value', 'DynamicSelection.selection']]
            : [],
        events: [
          [callback(i), 'request', `candidate-${i}`, current],
          ...(target === 'vue3' ? [[i, 'update:selection', `candidate-${i}`, current]] : []),
        ],
      })),
      retired: [disposed, disposed],
      events: [],
    }));
  }
  assert.deepEqual(reference, expected('reference'));
  const browser = await chromium.launch({ executablePath: process.env.PUI_CHROMIUM_EXECUTABLE });
  t.after(() => browser.close());
  for (const [target, emit] of Object.entries(modernTargets))
    await t.test(target, async () => {
      const generated = emit(ir);
      typecheckNativeModule(
        generated +
          `
        declare const instance: DynamicSelectionHandle;
        const current: string = instance.current;
        const result = instance.choose('candidate');
        if (result.status === 'committed') { const value: string = result.value; }
        // @ts-expect-error candidates must be text
        instance.choose(1);
        instance.discard();
      `,
        target
      );
      async function exercise(source) {
        const bundle = await bundleGenerated(target, source, {
          mount: selectionMount,
          client: selectionClient,
          namespace: 'dynamic-selection',
        });
        const page = await browser.newPage(),
          errors = [];
        page.on('pageerror', (error) => errors.push(error.message));
        try {
          await page.addScriptTag({ content: bundle.outputFiles[0].text });
          const trace = await page.evaluate(selectionTrace, { runs, rejectAt });
          assert.deepEqual(errors, []);
          return trace;
        } finally {
          await page.close();
        }
      }
      assert.deepEqual(await exercise(generated), expected(target));
      if (fixed) {
        let replacements = 0;
        const unchecked = generated.replace(
          /[\w$]+\.selection\.kind\s*!==\s*[\w$]+\.selection\.kind\b/g,
          () => {
            replacements++;
            return 'false';
          }
        );
        assert.equal(replacements, 1, `${target} fixed selection presence check`);
        const switched = runs.map((run) => run.map((value) => value ?? 'initial'));
        assert.deepEqual(await exercise(unchecked), expected(target, switched));
        return;
      }
      // Suppress only owner publication. Initialization, input reads and dispatch stay intact.
      const dropped = generated.replace(
        /([\w$]+\.selection\.kind === "present" &&)/,
        'false && $1'
      );
      assert.notEqual(dropped, generated, `${target} missed owner publication`);
      assert.deepEqual(
        await exercise(dropped),
        expected(
          target,
          runs.map((run, i) => run.map(() => accepted[i][0]))
        )
      );
    });
}

test('native public transactions preserve activation, disabled state, class tokens, and root style', async (t) => {
  const ir = nativeControlCounter();
  const browser = await chromium.launch({ executablePath: process.env.PUI_CHROMIUM_EXECUTABLE });
  t.after(() => browser.close());
  for (const [target, emit] of Object.entries(modernTargets))
    await t.test(target, async () => {
      const unit = analyzeComponent(ir, target);
      assert.equal(unit.bodies.get(ir.id).localOnly, false);
      assert.equal(localModuleBlocker(unit), undefined);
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
  const browser = await chromium.launch({ executablePath: process.env.PUI_CHROMIUM_EXECUTABLE });
  t.after(() => browser.close());
  for (const [target, emit] of Object.entries(modernTargets))
    await t.test(target, async () => {
      const unit = analyzeComponent(ir, target);
      assert.equal(unit.bodies.get(ir.id).localOnly, false);
      assert.equal(localModuleBlocker(unit), undefined);
      const generated = emit(ir);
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
  ir.props.push({
    id: 'injectionCollision',
    name: 'context_level',
    type: 'text',
    source: ir.source,
    default: { kind: 'text', value: 'collision' },
  });
  const browser = await chromium.launch({ executablePath: process.env.PUI_CHROMIUM_EXECUTABLE });
  t.after(() => browser.close());
  for (const [target, emit] of Object.entries(modernTargets))
    await t.test(target, async () => {
      const unit = analyzeComponent(ir, target);
      assert.equal(unit.bodies.get(ir.id).localOnly, false);
      assert.equal(localModuleBlocker(unit), undefined);
      const generated = emit(ir);
      typecheckNativeModule(generated, target);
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
  const browser = await chromium.launch({ executablePath: process.env.PUI_CHROMIUM_EXECUTABLE });
  t.after(() => browser.close());
  for (const [target, emit] of Object.entries(modernTargets))
    await t.test(target, async () => {
      const unit = analyzeComponent(ir, target);
      assert.equal(unit.bodies.get(ir.id).localOnly, false);
      assert.equal(localModuleBlocker(unit), undefined);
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

test('public Context provision follows the live state, including a normalized Vue 2 delegate collision', async (t) => {
  const ir = localCounter(),
    { source } = ir;
  const {
    keys: [key],
  } = contextProvider();
  key.binding = { ...key.binding, type: 'number' };
  ir.keys = [
    key,
    {
      binding: { ...key.binding, id: 'nextKey', name: 'NEXT' },
      exportName: 'NEXT',
      debugName: 'next',
    },
  ];
  ir.props.push({
    id: 'extra',
    name: 'pui-provide',
    type: 'text',
    default: { kind: 'text', value: 'default' },
    source,
  });
  ir.provides = [
    { key: key.binding.id, fn: 'currentCount', source },
    { key: 'nextKey', fn: 'currentCount', source },
  ];
  ir.view.children.push({ kind: 'slot', source });
  const mount = {
    react: `import {createRef, createElement as h} from 'react';
      import {createRoot} from 'react-dom/client'; import {flushSync} from 'react-dom';
      import {useContextSnapshot, useRequiredContext} from '@proto.ui/compiler/support/react';
      function mount() {
        const root=createRoot(document.querySelector('main')), ref=createRef();
        function Child(){const a=useRequiredContext(LEVEL, 'test'), b=useRequiredContext(NEXT,'test');
          read=()=>[a.getSnapshot(),b.getSnapshot()];
          return h('b',null,useContextSnapshot(a)+'/'+useContextSnapshot(b));}
        flushSync(()=>root.render(h(LocalCounter,{initial:7,ref},h(Child))));
        return {handle:ref.current, run(fn){let early;flushSync(()=>{early=fn()});return early},dispose:()=>root.unmount()};
      }`,
    vue3: `import {createApp, shallowRef, h, inject, nextTick} from 'vue';
      function mount(){const ref=shallowRef();
        const Child={setup(){const a=inject(LEVEL), b=inject(NEXT); read=()=>[a(),b()];return ()=>h('b',read().join('/'));}};
        const app=createApp({render:()=>h(LocalCounter,{initial:7,ref},{default:()=>h(Child)})});
        app.mount('main'); return {handle:ref.value,async run(fn){const early=fn();await nextTick();return early},dispose:()=>app.unmount()};
      }`,
    vue2: `import Vue from 'vue';
      function mount(){const Child=Vue.extend({inject:{a:{from:LEVEL}, b:{from:NEXT}}, render(h){read=()=>[this.a(),this.b()];return h('b',[read().join('/')]);}});
        const vm=new Vue({render(h){return h(LocalCounter,{props:{initial:7,puiProvide:'occupied'},ref:'node'},[h(Child)])}}).$mount();document.querySelector('main').append(vm.$el);
        return {handle:vm.$refs.node.handle,async run(fn){const early=fn();await vm.$nextTick();return early}, dispose:()=>vm.$destroy()};
      }`,
  };
  const client = `import {LocalCounter, LEVEL, NEXT} from 'generated:LocalCounter';
    let read;
    window.exercise = async () => {const {handle,run,dispose}=mount();
      try { const before = document.querySelector('b').textContent;
        const early = await run(()=>[handle.increment().status, ...read()]);
        return [before, early, document.querySelector('b').textContent, handle.count];
      } finally {dispose()}
    };`;
  const browser = await chromium.launch({ executablePath: process.env.PUI_CHROMIUM_EXECUTABLE });
  t.after(() => browser.close());
  for (const [target, emit] of Object.entries(modernTargets))
    await t.test(target, async () => {
      const generated = emit(ir);
      typecheckNativeModule(generated, target);
      const result = await bundleGenerated(target, generated, {
        mount,
        client,
        namespace: 'state-provider',
      });
      const page = await browser.newPage(),
        errors = [];
      page.on('pageerror', (e) => errors.push(e.message));
      try {
        await page.setContent('<main></main>');
        await page.addScriptTag({ content: result.outputFiles[0].text });
        assert.deepEqual(await page.evaluate(() => window.exercise()), [
          '7/7',
          ['committed', 8, 8],
          '8/8',
          8,
        ]);
        assert.deepEqual(errors, []);
      } finally {
        await page.close();
      }
    });
});

test('a Context key cannot replace a public handle export', () => {
  const ir = localCounter(),
    {
      keys: [key],
    } = contextProvider();
  ir.keys = [
    { ...key, exportName: 'LocalCounterHandle', binding: { ...key.binding, type: 'number' } },
  ];
  ir.provides = [{ key: key.binding.id, fn: 'currentCount', source: ir.source }];
  for (const emit of Object.values(modernTargets))
    assert.throws(
      () => emit(ir),
      (error) =>
        error.code === 'host-name' &&
        error.bindings.includes(key.binding.id) &&
        error.bindings.includes(ir.id)
    );
});

test('a React provider on a logical slot retains cleanup without a mounted action', () => {
  const ir = lifecycleCounter();
  ir.view = { kind: 'slot', source: ir.source };
  ir.keys = contextProvider().keys;
  ir.provides = [{ key: ir.keys[0].binding.id, fn: 'currentCount', source: ir.source }];
  assert.equal(localModuleBlocker(analyzeComponent(ir, 'react')), undefined);
  typecheckNativeModule(emitReact(ir), 'react');
});

test('mounted requires a physical target even with a provider or slot fallback', () => {
  const ir = confirmedLifecycleCounter();
  ir.keys = contextProvider().keys;
  ir.provides = [{ key: ir.keys[0].binding.id, fn: 'currentCount', source: ir.source }];
  const fallback = ir.view;
  for (const children of [undefined, [], [fallback]]) {
    ir.view = {
      kind: 'slot',
      source: { ...ir.source, start: 7, end: 11 },
      ...(children && { children }),
    };
    for (const [target, emit] of Object.entries({
      ...modernTargets,
      flutter: emitFlutter,
      gpui: emitGpui,
    })) {
      assert.throws(
        () => emit(ir),
        (error) =>
          error.code === 'host-lowering' &&
          error.bindings.includes(ir.id) &&
          error.source?.start === 7 &&
          error.source.end === 11 &&
          /mounted.*physical/.test(error.message),
        target
      );
    }
  }
});

test('mounted on a WC slot confirms the connected host without borrowing children', async (t) => {
  const ir = confirmedLifecycleCounter();
  ir.view = { kind: 'slot', source: ir.source };
  const generated = emitWebComponents(ir);
  typecheckNativeModule(generated, 'web-components');
  const bundle = await bundleGenerated('web-components', generated, {
    namespace: 'confirmed-host-slot',
    mount,
    client: `import {LifecycleCounter as ReturnedValues} from "generated:LifecycleCounter";
      window.traceHost = async () => {
        const host = new ReturnedValues();
        const events = [];
        const settle = () => new Promise(resolve => setTimeout(resolve, 0));
        host.addEventListener("ended", e => events.push(e.detail));
        document.body.append(host);
        await settle();
        const empty = [host.childElementCount, events.slice()];
        host.append(document.createElement("span"));
        host.replaceChildren(document.createElement("i"));
        host.remove(); document.body.append(host);
        await settle();
        const retained = events.slice();
        host.remove(); await settle();
        return {empty, retained, events};
      };`,
  });
  const browser = await chromium.launch({ executablePath: process.env.PUI_CHROMIUM_EXECUTABLE });
  t.after(() => browser.close());
  const page = await browser.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.addScriptTag({ content: bundle.outputFiles[0].text });
  const live = ['creation', 'confirmation'];
  assert.deepEqual(await page.evaluate(() => window.traceHost()), {
    empty: [0, live],
    retained: live,
    events: [...live, 'ended'],
  });
  assert.deepEqual(errors, []);
});

test('React StrictMode confirms once and server rendering never confirms', async (t) => {
  const generated = modernTargets.react(confirmedLifecycleCounter());
  const bundle = await bundleGenerated('react', generated, {
    namespace: 'confirmed-react-strict',
    development: true,
    mount: lifecycleMount,
    client: `import { LifecycleCounter } from 'generated:LifecycleCounter';
      import { StrictMode } from 'react';
      import { renderToString } from 'react-dom/server';
      window.exerciseStrict = async () => {
        const events = [];
        const view = createElement(StrictMode, null, createElement(LifecycleCounter, { onEnded: event => events.push(event) }));
        const html = renderToString(view);
        await Promise.resolve();
        const ssr = events.slice();
        const host = document.body.appendChild(document.createElement('div'));
        const root = createRoot(host);
        flushSync(() => root.render(view));
        await new Promise(resolve => setTimeout(resolve, 0));
        flushSync(() => root.unmount());
        await Promise.resolve();
        return { html, ssr, events };
      };`,
  });
  const browser = await chromium.launch({ executablePath: process.env.PUI_CHROMIUM_EXECUTABLE });
  t.after(() => browser.close());
  const page = await browser.newPage();
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await page.addScriptTag({ content: bundle.outputFiles[0].text });
  const { html, ssr, events } = await page.evaluate(() => window.exerciseStrict());
  assert.deepEqual(errors, []);
  assert.match(html, /initial/);
  assert.deepEqual(ssr, []);
  assert.deepEqual(events, ['creation', 'confirmation', 'ended']);
});

test('only a confirmed view receives mounted actions after creation', async (t) => {
  const ir = confirmedLifecycleCounter();
  const browser = await chromium.launch({ executablePath: process.env.PUI_CHROMIUM_EXECUTABLE });
  t.after(() => browser.close());
  for (const [runtime, emit] of Object.entries(modernTargets))
    await t.test(runtime, async () => {
      const generated = emit(ir);
      typecheckNativeModule(generated, runtime);
      const bundle = await bundleGenerated(runtime, generated, {
        mount: lifecycleMount,
        namespace: `confirmed-${runtime}`,
        client: `import { LifecycleCounter } from 'generated:LifecycleCounter';
          window.confirmMount = async () => {
            const withdrawn = [], live = [];
            const first = mount(value => withdrawn.push(value));
            await first.dispose();
            const second = mount(value => live.push(value));
            await new Promise(resolve => setTimeout(resolve, 0));
            await second.dispose();
            return { withdrawn, live };
          };`,
      });
      const page = await browser.newPage();
      t.after(() => page.close());
      const errors = [];
      page.on('pageerror', (error) => errors.push(error.message));
      await page.addScriptTag({ content: bundle.outputFiles[0].text });
      const { withdrawn, live } = await page.evaluate(() => window.confirmMount());
      assert.deepEqual(errors, []);
      assert.equal(withdrawn.includes('confirmation'), false);
      assert.deepEqual(live, ['creation', 'confirmation', 'ended']);
    });
});

test('native lifecycle actions run on mount and dispose', async (t) => {
  const ir = lifecycleCounter(),
    browser = await chromium.launch({ executablePath: process.env.PUI_CHROMIUM_EXECUTABLE });
  t.after(() => browser.close());
  for (const runtime of Object.keys(modernTargets))
    await t.test(runtime, async () => {
      const generated = modernTargets[runtime](ir);
      assert.equal(localModuleBlocker(analyzeComponent(ir, runtime)), undefined);
      typecheckNativeModule(
        generated +
          '\ndeclare const instance: LifecycleCounterHandle; const count: string = instance.count;',
        runtime
      );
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
  for (const runtime of Object.keys(modernTargets))
    await t.test(runtime, async () => {
      const generated = modernTargets[runtime](ir);
      assert.equal(localModuleBlocker(analyzeComponent(ir, runtime)), undefined);
      typecheckNativeModule(
        generated +
          '\ndeclare const instance: NativeTaskCounterHandle; const status: string = instance.status; instance.begin();',
        runtime
      );
      await exerciseTask(browser, runtime, generated, ir.name, ['done']);
    });
});

test('native task continuations carry typed parameters and results', async (t) => {
  const ir = nativeTaskResult(),
    unbound = nativeTaskResult(),
    browser = await chromium.launch({ executablePath: process.env.PUI_CHROMIUM_EXECUTABLE });
  delete unbound.externs[0].intrinsic;
  t.after(() => browser.close());
  for (const runtime of Object.keys(modernTargets))
    await t.test(runtime, async () => {
      const generated = modernTargets[runtime](ir);
      assert.equal(localModuleBlocker(analyzeComponent(ir, runtime)), undefined);
      assert.throws(() => modernTargets[runtime](unbound), {
        code: 'extern-unbound',
        message: /Register extern "native\.delay"/,
      });
      typecheckNativeModule(generated, runtime);
      await exerciseTask(browser, runtime, generated, ir.name, [7]);
    });
});

test('native tasks resume across sequential awaits and supersede stale work', async (t) => {
  const ir = nativeTaskMultiAwait(),
    browser = await chromium.launch({ executablePath: process.env.PUI_CHROMIUM_EXECUTABLE });
  t.after(() => browser.close());
  for (const runtime of Object.keys(modernTargets))
    await t.test(runtime, async () => {
      const generated = modernTargets[runtime](ir);
      assert.equal(localModuleBlocker(analyzeComponent(ir, runtime)), undefined);
      typecheckNativeModule(generated, runtime);
      await exerciseTask(browser, runtime, generated, ir.name, [7, 8], true);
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
      assert.equal(localModuleBlocker(analyzeComponent(ir, 'react')), undefined);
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
  const browser = await chromium.launch({ executablePath: process.env.PUI_CHROMIUM_EXECUTABLE });
  t.after(() => browser.close());
  const probe = {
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
  };
  for (const name of ['puiDispose', 'pui-dispose'])
    await t.test(name, async () => {
      const ir = latchedVersion();
      ir.props[0] = { ...ir.props[0], name };
      const generated = emitVue2(ir);
      typecheckLatched(generated, 'vue2');
      const bundle = await bundleGenerated('vue2', generated, probe),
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
});

function serialViewCounter() {
  const ir = nativeTaskCounter(),
    { source } = ir,
    load = ir.behaviors.find((fn) => fn.binding.id === 'load'),
    setStatus = (value) => ({
      kind: 'set',
      target: 'status',
      value: { kind: 'lit', value: { kind: 'text', value } },
      source,
    });
  ir.tasks[0].policy = 'serial';
  // A distinct pending projection makes publication before each finished signal observable.
  load.body[0].args = [{ kind: 'lit', value: { kind: 'number', bits: '4030000000000000' } }]; // 16 ms
  load.body.unshift(setStatus('running'));
  const cancel = { kind: 'call', fn: 'load', effect: 'cancel', args: [], source };
  for (const [name, body] of [
    ['cancelNow', [cancel, setStatus('unpublished'), { kind: 'return', source }]],
    [
      'cancelThenFail',
      [
        cancel,
        setStatus('unpublished'),
        { kind: 'fail', reason: 'refused', source: { ...source, start: 17, end: 24 } },
      ],
    ],
  ]) {
    ir.actions.push({ name, fn: name });
    ir.behaviors.push({
      binding: { id: name, name, type: 'unit', source },
      phase: 'action',
      params: [],
      dependencies: [],
      body,
    });
  }
  return ir;
}

const serialTaskMount = {
  vue2: `import Vue from 'vue';
    function mount(listener, styleProjection) {
      const vm=new Vue({data:()=>({visible:true,listener}),render(h){return h('keep-alive',this.visible?[h(NativeTaskCounter,{ref:'task',props:{styleProjection},on:{finished:this.listener}})]:[]);}}).$mount();
      document.body.append(vm.$el);
      return {current:()=>vm.$refs.task.handle,dispose:()=>vm.$destroy(),render(visible,next){vm.visible=visible;vm.listener=next;return vm.$nextTick();}};
    }`,
  react: `import { Activity, createElement, createRef } from 'react';
    import { createRoot } from 'react-dom/client'; import { flushSync } from 'react-dom';
    function mount(listener, styleProjection) {
      const root = createRoot(document.body.appendChild(document.createElement('main'))), ref = createRef();
      const render = (visible, onFinished) => flushSync(() => root.render(createElement(Activity,
        { mode: visible ? 'visible' : 'hidden' }, createElement(NativeTaskCounter, { ref, styleProjection, onFinished }))));
      render(true, listener);
      return { current: () => ref.current, render, dispose: () => flushSync(() => root.unmount()) };
    }`,
  vue3: `import { createApp, h, KeepAlive, nextTick, shallowRef } from 'vue';
    function mount(listener, styleProjection) {
      const handle = shallowRef(), shown = shallowRef(true), onFinished = shallowRef(listener);
      const app = createApp({ setup: () => () => h(KeepAlive, null, () => shown.value
        ? h(NativeTaskCounter, { ref: handle, styleProjection, onFinished: onFinished.value }) : null) });
      app.mount(document.body.appendChild(document.createElement('main')));
      return { current: () => handle.value, dispose: () => app.unmount(),
        render(visible, next) { shown.value = visible; onFinished.value = next; return nextTick(); } };
    }`,
};

const serialTaskClient = `import { NativeTaskCounter } from 'generated:NativeTaskCounter';
  const events = [], listen = name => value => events.push([name, value, handle.status]);
  const instance = mount(listen('initial'), projection => ({
    color: Object.isFrozen(projection) && projection.status === 'done' ? 'green' : 'blue'
  })), handle = instance.current(), latest = listen('latest');
  window.probe = { handle, events, dispose: instance.dispose,
    update: () => instance.render(true, latest),
    hide: () => instance.render(false, latest),
    async reveal() { await instance.render(true, latest); return instance.current() === handle; }
  };`;

async function serialTaskTrace(run, advance, appearance) {
  const startPair = ({ handle }) => [handle.begin(), handle.begin()],
    read = ({ handle, events }) => [handle.status, ...events.splice(0)],
    tick = async () => {
      await advance();
      return run(read);
    };
  const starts = await run(startPair),
    failure = await run(({ handle }) => handle.cancelThenFail()),
    pending = await run(read),
    initialColor = await appearance('blue');
  await run((probe) => probe.update());
  const rollback = [await tick(), await tick()];
  const completedColor = await appearance('green');
  const cancelStarts = await run(startPair),
    cancellation = await run(({ handle }) => handle.cancelNow()),
    cancelled = [await tick(), await tick()];
  const viewStarts = await run(startPair);
  await run((probe) => probe.hide());
  const retained = await run((probe) => probe.reveal()),
    revealed = [await tick(), await tick()],
    reused = await run(({ handle }) => handle.begin()),
    completed = await tick();
  const finalStarts = await run(startPair);
  await run((probe) => probe.dispose());
  await advance();
  await advance();
  const retired = await run(({ handle, events }) => [handle.begin(), handle.cancelNow(), events]);
  return {
    starts,
    failure,
    pending,
    initialColor,
    rollback,
    completedColor,
    cancelStarts,
    cancellation,
    cancelled,
    viewStarts,
    retained,
    revealed,
    reused,
    completed,
    finalStarts,
    retired,
  };
}

test('public serial view tasks roll back cancellation and retire active and queued work', async (t) => {
  const ir = serialViewCounter(),
    events = [],
    pending = [],
    listeners = {};
  // The reference executes public actions and has no native button activation binding.
  delete ir.view.activate;
  const reference = lowerReference(ir)({
    listeners,
    externs: {
      delay() {
        const { promise, resolve } = Promise.withResolvers();
        pending.push(resolve);
        return promise;
      },
    },
  });
  const { handle } = reference,
    listen = (name) => (value) => events.push([name, value, handle.status]);
  listeners.finished = listen('initial');
  const probe = {
    handle,
    events,
    dispose: reference.dispose,
    hide: reference.detach,
    update() {
      listeners.finished = listen('latest');
    },
    reveal() {
      reference.attach();
      return reference.handle === handle;
    },
  };
  // Resolve even aborted operations to exercise late delivery in the independent scheduler.
  const expected = await serialTaskTrace(
    (fn) => fn(probe),
    () => pending.shift()?.({ kind: 'ok', value: 16 }),
    () => (handle.status === 'done' ? 'green' : 'blue')
  );
  const commit = { status: 'committed' },
    pair = [commit, commit],
    disposed = { status: 'disposed' },
    finished = ['latest', 'done', 'done'],
    quiet = [['running'], ['running']];
  assert.deepEqual(expected, {
    starts: pair,
    failure: { status: 'failed', reason: 'refused', source: { ...ir.source, start: 17, end: 24 } },
    pending: ['running'],
    initialColor: 'blue',
    rollback: [
      ['running', finished],
      ['done', finished],
    ],
    completedColor: 'green',
    cancelStarts: pair,
    cancellation: commit,
    cancelled: [['unpublished'], ['unpublished']],
    viewStarts: pair,
    retained: true,
    revealed: quiet,
    reused: commit,
    completed: ['done', finished],
    finalStarts: pair,
    retired: [disposed, disposed, []],
  });
  const browser = await chromium.launch({ executablePath: process.env.PUI_CHROMIUM_EXECUTABLE });
  t.after(() => browser.close());
  for (const target of Object.keys(modernTargets)) {
    const generated = modernTargets[target](ir);
    typecheckNativeModule(
      generated +
        `
      declare const instance: NativeTaskCounterHandle;
      const current: string = instance.status;
      instance.begin(); instance.cancelNow();
      const failure = instance.cancelThenFail();
      if (failure.status === 'failed') { const file: string = failure.source.file; }
    `,
      target
    );
    async function exercise(source) {
      const bundle = await bundleGenerated(target, source, {
        mount: serialTaskMount,
        client: serialTaskClient,
        namespace: `serial-view-${target}`,
      });
      const page = await browser.newPage(),
        errors = [];
      page.on('pageerror', (error) => errors.push(error.message));
      try {
        await page.clock.install({ time: new Date('2025-01-01T00:00:00Z') });
        await page.clock.pauseAt(new Date('2025-01-01T00:01:00Z'));
        await page.addScriptTag({ content: bundle.outputFiles[0].text });
        const mounted = await page.evaluateHandle(() => window.probe);
        const trace = await serialTaskTrace(
          (fn) => mounted.evaluate(fn),
          () => page.clock.runFor(20),
          async (color) => {
            await page.waitForFunction(
              (value) => document.querySelector('button')?.style.color === value,
              color,
              { polling: 10, timeout: 2000 }
            );
            return page.evaluate(() => document.querySelector('button').style.color);
          }
        );
        assert.deepEqual(errors, [], target);
        return trace;
      } finally {
        await page.close();
      }
    }
    assert.deepEqual(await exercise(generated), expected, target);
    // Bind instead of invoking the generated cancellation, leaving the SDK and oracle intact.
    const stale = await exercise(generated.replaceAll(/\.cancel\b/g, '.cancel.bind'));
    assert.deepEqual(
      stale,
      { ...expected, cancelled: expected.rollback },
      `${target} lost cancellation`
    );
  }
});

function contextTaskCounter() {
  const ir = nativeTaskCounter(),
    { source } = ir,
    reader = contextReader(),
    [visible] = reader.behaviors,
    level = visible.body[0].value,
    initial = ir.behaviors.find((fn) => fn.binding.id === 'initialStatus'),
    load = ir.behaviors.find((fn) => fn.binding.id === 'load');
  ir.keys = reader.keys;
  ir.consumes = reader.consumes;

  initial.dependencies = visible.dependencies;
  initial.body = visible.body;
  ir.behaviors.push(visible, {
    ...visible,
    binding: { id: 'readLevel', name: 'readLevel', type: 'text', source },
    phase: 'action',
  });
  ir.projections.push({ name: 'level', fn: visible.binding.id });
  ir.actions.push({ name: 'readLevel', fn: 'readLevel' });
  load.dependencies.push(level.id);
  load.body[0].args = [{ kind: 'lit', value: { kind: 'number', bits: '4030000000000000' } }]; // 16 ms
  load.body[1].value = level;
  load.body[2].value = { kind: 'ref', id: 'before' };
  load.body.unshift({
    kind: 'let',
    binding: { id: 'before', name: 'before', type: 'text', source },
    value: level,
    source,
  });
  delete ir.view.activate;
  ir.view.children.push(...reader.view.children);
  return ir;
}

const contextTaskMount = {
  react: `import { createElement, createRef } from 'react';
    import { createRoot } from 'react-dom/client'; import { flushSync } from 'react-dom';
    function mount(onFinished) {
      const root = createRoot(document.body.appendChild(document.createElement('main'))), ref = createRef();
      let provider = LEVEL.createProvider('first');
      const render = () => flushSync(() => root.render(createElement(LEVEL.Provider, { value: provider },
        createElement(NativeTaskCounter, { ref, onFinished }, createElement('strong', null, 'slot')))));
      render();
      return { current: () => ref.current, dispose: () => flushSync(() => root.unmount()),
        update(value, replace) {
          if (!replace) return flushSync(() => provider.publish(value));
          const retired = provider;
          provider = LEVEL.createProvider(value);
          render();
          flushSync(() => retired.publish('retired'));
        } };
    }`,
  vue3: `import { createApp, h, nextTick, provide, ref, shallowRef } from 'vue';
    function mount(onFinished) {
      const value = ref('first'), handle = shallowRef();
      const app = createApp({ setup() {
        provide(LEVEL, () => value.value);
        return () => h(NativeTaskCounter, { ref: handle, onFinished }, { default: () => h('strong', 'slot') });
      } });
      app.mount(document.body.appendChild(document.createElement('main')));
      return { current: () => handle.value, dispose: () => app.unmount(),
        update(next) { value.value = next; return nextTick(); } };
    }`,
  vue2: `import Vue from 'vue';
    function mount(onFinished) {
      const vm = new Vue({ data: () => ({ value: 'first' }),
        provide() { return { [LEVEL]: () => this.value }; },
        render(h) { return h(NativeTaskCounter, { ref: 'task', on: { finished: onFinished } }, [h('strong', ['slot'])]); }
      }).$mount();
      document.body.append(vm.$el);
      return { current: () => vm.$refs.task.handle, dispose: () => vm.$destroy(),
        update(next) { vm.value = next; return vm.$nextTick(); } };
    }`,
};

const contextTaskClient = `import { NativeTaskCounter, LEVEL } from 'generated:NativeTaskCounter';
  const events = [], instance = mount(value => events.push(value));
  window.probe = { ...instance, handle: instance.current(), events };`;

test('serial task externs validate completions, advance the queue and abort on disposal', async (t) => {
  const fixture = resumedFailure();
  // The host result reader is imported lazily, after this parameter has entered scope.
  fixture.behaviors.find((fn) => fn.phase === 'task').params[0].name = 'checkTaskResult';
  const ir = {
      ...fixture,
      externs: fixture.externs.map((external) => ({
        ...external,
        targets: [...external.targets, 'vue2', 'vue3'],
      })),
    },
    bindings = { 'fixture.load-keyed-item': { module: './keyed-loader', export: 'loadKeyedItem' } },
    browser = await chromium.launch({ executablePath: process.env.PUI_CHROMIUM_EXECUTABLE });
  t.after(() => browser.close());
  const client = `import { FailureReader as NativeTaskCounter, EXPECTED_DOCUMENT as LEVEL } from 'generated:FailureReader';
    import { HostValueError } from '@proto.ui/compiler/support/values';
    const failures = [];
    window.addEventListener('error', event => {
      if (event.error instanceof HostValueError) {
        failures.push(event.error.code);
        event.preventDefault();
      }
    });
    window.probe = { mount, failures, requests: [] };`;
  const keyedLoader = `export function loadKeyedItem(key, signal) {
    const { requests, handle } = window.probe, { promise, resolve } = Promise.withResolvers();
    requests.push({ key, signal, resolve, stage: handle.stage });
    if (requests.length === 1) window.probe.nested = [handle.begin('nested'), handle.startAndFail('discarded')];
    return promise;
  }`;
  for (const [target, emit] of Object.entries(modernTargets))
    await t.test(target, async () => {
      const generated = emit(ir, { bindings });
      typecheckNativeModule(
        generated +
          `
        declare const result: ReadDocumentResult;
        const textResult: string = result;
        // @ts-expect-error the checked extern returns text
        const numberResult: number = result;
      `,
        target,
        {
          'keyed-loader':
            'export function loadKeyedItem(key: string, signal: AbortSignal): Promise<string>;',
        }
      );
      const conflict = structuredClone(ir);
      conflict.keys[0].exportName = 'ReadDocumentResult';
      assert.throws(
        () => emit(conflict, { bindings }),
        (error) =>
          /Two native exports/.test(error.message) &&
          error.bindings.includes('readDocument') &&
          error.bindings.includes('documentKey')
      );
      async function exercise(source) {
        const bundle = await bundleGenerated(target, source, {
          mount: contextTaskMount,
          client,
          keyedLoader,
          namespace: `serial-extern-${target}`,
        });
        const page = await browser.newPage(),
          errors = [];
        page.on('pageerror', (error) => errors.push(error.message));
        try {
          await page.addScriptTag({ content: bundle.outputFiles[0].text });
          const trace = await page.evaluate(async () => {
            const { mount, requests, failures } = window.probe,
              instance = mount(),
              handle = instance.current(),
              read = (reader) => [reader.stage, reader.accepted],
              turn = () => new Promise((resolve) => setTimeout(resolve, 0));
            window.probe.handle = handle;
            const starts = [handle.begin('bad'), handle.begin('next')];
            const nested = window.probe.nested.map((item) => item.status);
            const finished = await Promise.all(window.probe.nested.map((item) => item.completion));
            const pending = [requests.length, ...read(handle)];
            requests[0].resolve(42);
            await turn();
            const rejected = [requests.length, ...read(handle)];
            requests[1].resolve('first');
            await turn();
            const advancing = [requests.length, ...read(handle)];
            requests[2].resolve('first');
            await turn();
            const committed = read(handle);
            handle.begin('late');
            const { signal, resolve } = requests[3];
            instance.dispose();
            const replacement = mount();
            await turn();
            const abort = [signal.aborted, signal.reason?.status];
            const freshHandle = (window.probe.handle = replacement.current());
            freshHandle.begin('late');
            resolve('first');
            await turn();
            const isolated = [
              freshHandle !== handle,
              !requests[4].signal.aborted,
              ...read(freshHandle),
            ];
            requests[4].resolve('first');
            await turn();
            const fresh = read(freshHandle);
            replacement.dispose();
            return {
              starts,
              nested,
              finished,
              pending,
              rejected,
              advancing,
              failures,
              committed,
              abort,
              isolated,
              fresh,
              signals: new Set(requests.map(({ signal }) => signal)).size,
              issued: requests.map(({ key, stage }) => [key, stage]),
            };
          });
          assert.deepEqual(errors, []);
          return trace;
        } finally {
          await page.close();
        }
      }
      const expected = {
        starts: [{ status: 'committed' }, { status: 'committed' }],
        nested: ['queued', 'queued'],
        finished: [
          { status: 'committed' },
          { status: 'failed', reason: 'start-refused', source: ir.source },
        ],
        pending: [1, 'checking@first', 0],
        rejected: [2, 'checking@first', 0],
        failures: ['invalid-host-value'],
        advancing: [3, 'checking@first', 1],
        committed: ['first', 2],
        abort: [true, 'owner-ended'],
        isolated: [true, true, 'checking@first', 0],
        fresh: ['first', 1],
        signals: 5,
        issued: ['bad', 'nested', 'next', 'late', 'late'].map((key) => [key, 'checking@first']),
      };
      assert.deepEqual(await exercise(generated), expected);
      assert.deepEqual(await exercise(emit(ir, { bindings, trustedHostTypes: true })), expected);
      const wrongKey = generated.replace(/readDocument\w*\((\w+), (\$signal\w*)\)/, (call) =>
        call.replace(/\(\w+,/, '("wrong",')
      );
      assert.notEqual(wrongKey, generated);
      assert.deepEqual(
        (await exercise(wrongKey)).issued,
        expected.issued.map(([, stage]) => ['wrong', stage])
      );
      // Leave the SDK and IR intact and remove only the generated group retirement.
      const leaked = generated.replace(/[\w$]+Tasks\.dispose\(\);/, '');
      assert.notEqual(leaked, generated);
      assert.deepEqual(await exercise(leaked), { ...expected, abort: [false, undefined] });
    });
});

async function contextTaskTrace(run, advance) {
  const read = ({ handle }) => [handle.status, handle.level, handle.readLevel()],
    initial = await run(read);
  await run(({ update }) => update('second'));
  const updated = await run(read),
    start = await run(({ handle }) => handle.begin());
  await run(({ update }) => update('third', true));
  const retained = await run(({ current, handle }) => current() === handle),
    replaced = await run(read);
  await run(({ update }) => update('fourth'));
  const pending = await run(({ handle, events }) => [handle.status, ...events]);
  await advance();
  const resumed = await run(read),
    captured = await run(({ events }) => events);
  await run(({ dispose }) => dispose());
  return { initial, updated, start, retained, replaced, pending, resumed, captured };
}

test('public context consumers retain live reads and task locals across a delay', async (t) => {
  const ir = contextTaskCounter(),
    key = ir.consumes[0].key,
    events = [],
    delay = Promise.withResolvers(),
    reference = lowerReference(ir)({
      context: { [key]: 'first' },
      listeners: { finished: (value) => events.push(value) },
      externs: { delay: () => delay.promise },
    });
  const probe = {
    handle: reference.handle,
    current: () => reference.handle,
    events,
    dispose: reference.dispose,
    update(value, replace) {
      if (replace) reference.bindContext({ [key]: value });
      else reference.updateContext({ [key]: value });
    },
  };
  const expected = await contextTaskTrace(
    (fn) => fn(probe),
    () => delay.resolve({ kind: 'ok', value: 16 })
  );
  const committed = (value) => ({ status: 'committed', value });
  assert.deepEqual(expected, {
    initial: ['first', 'first', committed('first')],
    updated: ['first', 'second', committed('second')],
    start: { status: 'committed' },
    retained: true,
    replaced: ['first', 'third', committed('third')],
    pending: ['first'],
    resumed: ['fourth', 'fourth', committed('fourth')],
    captured: ['second'],
  });

  // The logical reference has no host slot. Add it only to the native root.
  ir.view.children.push({ kind: 'slot', source: ir.source });
  const browser = await chromium.launch({ executablePath: process.env.PUI_CHROMIUM_EXECUTABLE });
  t.after(() => browser.close());
  for (const [target, emit] of Object.entries(modernTargets))
    await t.test(target, async () => {
      const generated = emit(ir);
      typecheckNativeModule(
        generated +
          `
          declare const instance: NativeTaskCounterHandle;
          const level: string = instance.level, statusValue: string = instance.status;
          const result = instance.readLevel();
          if (result.status === 'committed') { const current: string = result.value; }
          instance.begin();
        `,
        target
      );
      async function exercise(source) {
        const bundle = await bundleGenerated(target, source, {
          mount: contextTaskMount,
          client: contextTaskClient,
          namespace: `context-task-${target}`,
        });
        const page = await browser.newPage(),
          errors = [];
        page.on('pageerror', (error) => errors.push(error.message));
        try {
          await page.clock.install({ time: new Date('2025-01-01T00:00:00Z') });
          await page.clock.pauseAt(new Date('2025-01-01T00:01:00Z'));
          await page.addScriptTag({ content: bundle.outputFiles[0].text });
          assert.equal(
            await page.evaluate(() => document.querySelector('button > strong')?.textContent),
            'slot'
          );
          const mounted = await page.evaluateHandle(() => window.probe);
          const trace = await contextTaskTrace(
            (fn) => mounted.evaluate(fn),
            () => page.clock.runFor(20)
          );
          assert.deepEqual(errors, []);
          return trace;
        } finally {
          await page.close();
        }
      }
      assert.deepEqual(await exercise(generated), expected);
      // Mutate only the emitted continuation. Reuse its pre-await local for
      // the write while leaving both the checked input and reference intact.
      const stale = generated.replace(/(\b[\w$]+\.status\s*=\s*)[\w$]+\.level\b/, '$1before');
      assert.notEqual(stale, generated);
      assert.deepEqual(await exercise(stale), {
        ...expected,
        resumed: ['second', 'fourth', committed('fourth')],
      });
    });
});

const compositeMount = {
  react: `import { createElement, createRef } from 'react';
    import { createRoot } from 'react-dom/client'; import { flushSync } from 'react-dom';
    function mount(host, initial, onChanged) {
      const root = createRoot(host), ref = createRef();
      const update = props => flushSync(() => root.render(createElement(CompositeProbe, { ...props, ref, onChanged })));
      update(initial);
      return { handle: ref.current, update, flush: flushSync, dispose: () => root.unmount() };
    }`,
  vue2: `import Vue from 'vue';
    function mount(host, initial, changed) {
      const vm = new Vue({ data: () => ({ inputs: initial }), render(h) {
        return h(CompositeProbe, { ref: 'probe', props: this.inputs, on: { changed } });
      }}).$mount();
      host.append(vm.$el);
      return { handle: vm.$refs.probe.handle, dispose: () => vm.$destroy(),
        update(next) { vm.inputs = next; return vm.$nextTick(); } };
    }`,
  vue3: `import { createApp, h, nextTick, shallowRef } from 'vue';
    function mount(host, initial, onChanged) {
      const ref = shallowRef(), inputs = shallowRef(initial);
      const app = createApp({ render: () => h(CompositeProbe, { ...inputs.value, ref, onChanged }) });
      app.mount(host);
      return { handle: ref.value, dispose: () => app.unmount(),
        update(next) { inputs.value = next; return nextTick(); } };
    }`,
};

test('golden Panel routes a lone press through the live helper guard until retirement', async (t) => {
  const snapshot = 'virtual/producer/Panel-5d2ddeaa/ir.json.golden';
  const text = readBaseline().get(snapshot);
  assert.notEqual(text, undefined, snapshot);
  const ir = JSON.parse(text);
  assert.equal(ir.version, 6);
  const locked = ir.props.find((prop) => prop.name === 'locked').id;
  const create = lowerReference(ir),
    panel = create({ props: { [locked]: true } });
  const expected = [panel.text];
  panel.dispatch('press.commit');
  expected.push(panel.text);
  panel.updateProps({ [locked]: false });
  expected.push(panel.text);
  const press = panel.dispatch;
  press('press.commit');
  expected.push(panel.text);
  panel.dispose();
  const fresh = create({ props: { [locked]: false } });
  assert.equal(press('press.commit').status, 'disposed');
  expected.push(fresh.text);
  fresh.dispose();
  assert.deepEqual(expected, ['idle', 'idle', 'idle', 'done', 'idle']);

  const client = `import { Panel as CompositeProbe } from 'generated:Panel';
    window.mountPanel = locked => {
      const host = document.body.appendChild(document.createElement('main'));
      return { ...mount(host, { locked }), button: host.querySelector('button') };
    };`;
  const browser = await chromium.launch({ executablePath: process.env.PUI_CHROMIUM_EXECUTABLE });
  t.after(() => browser.close());
  for (const [target, emit] of Object.entries(modernTargets))
    await t.test(target, async () => {
      const generated = emit(ir);
      typecheckNativeModule(generated, target);
      async function exercise(source) {
        const bundle = await bundleGenerated(target, source, {
          mount: compositeMount,
          client,
          namespace: 'panel',
        });
        const page = await browser.newPage(),
          errors = [];
        page.on('pageerror', (error) => errors.push(error.message));
        try {
          await page.addScriptTag({ content: bundle.outputFiles[0].text });
          const trace = await page.evaluate(async () => {
            const panel = window.mountPanel(true),
              button = panel.button;
            const click = async () => {
              button.click();
              await new Promise((resolve) => setTimeout(resolve, 0));
            };
            const values = [button.textContent];
            await click();
            values.push(button.textContent);
            await panel.update({ locked: false });
            values.push(button.textContent);
            await click();
            values.push(button.textContent);
            panel.dispose();
            const fresh = window.mountPanel(false);
            await click();
            values.push(fresh.button.textContent);
            fresh.dispose();
            return values;
          });
          assert.deepEqual(errors, []);
          return trace;
        } finally {
          await page.close();
        }
      }
      assert.deepEqual(await exercise(generated), expected);
      const mutated = generated.replace('"done"', '"changed"');
      assert.notEqual(mutated, generated);
      assert.deepEqual(await exercise(mutated), expected.with(3, 'changed'));
    });
});

const compositeClient = `import { CompositeProbe } from 'generated:CompositeProbe';
  window.diagnostics = [];
  console.error = error => window.diagnostics.push([error.code, error.origin]);
  window.mountComposite = (initial, changed) => {
    const host = document.body.appendChild(document.createElement('main'));
    return { ...mount(host, initial, changed), view() {
      const span = host.querySelector('span');
      return [span.textContent, span.style.color];
    } };
  };`;

async function compositeTrace(mount = window.mountComposite) {
  const events = [],
    probe = mount({ gate: 'open' }, (value) => events.push(value)),
    { handle, flush = (run) => run() } = probe,
    read = () => [...probe.view(), handle.samePresence, handle.sameChip],
    chip = { version: 'v1', score: 7, label: 'saved', tokens: ['chip', 'active'] };
  async function apply(next) {
    const result = await flush(() => handle.apply(next));
    return { result, view: read(), events: events.splice(0) };
  }
  const initial = read();
  await probe.update({
    gate: 'open',
    leftText: 'kept',
    optA: 'x',
    styleProjection: () => ({ color: 'green' }),
  });
  const accepted = read();
  await probe.update({
    leftText: 'a',
    optA: 'x',
    optB: 'x',
    styleProjection: () => ({ color: 'red' }),
  });
  const rejected = read(),
    ready = await apply({ kind: 'ok', value: chip }),
    failed = await apply({ kind: 'err', error: 'boom' });
  await probe.update({
    gate: 'locked',
    leftText: 'a',
    optA: 'x',
    optB: 'x',
    styleProjection: () => ({ color: 'blue' }),
  });
  const recovered = read(),
    locked = await apply({ kind: 'ok', value: chip });
  probe.dispose();
  return { initial, accepted, rejected, ready, failed, recovered, locked };
}

function compositeReference(ir) {
  const create = lowerReference(ir);
  return compositeTrace(({ gate }, changed) => {
    const instance = create({ props: { 'prop:gate': gate }, listeners: { changed } });
    let color = '';
    return {
      handle: instance.handle,
      view: () => [instance.text, color],
      dispose: instance.dispose,
      update({ leftText, optA, optB, gate, styleProjection }) {
        const publish = () =>
          instance.updateProps({
            'prop:leftText': leftText,
            'prop:optA': optA,
            'prop:optB': optB,
            'prop:gate': gate,
          });
        if (gate === undefined) return assert.throws(publish, TypeError);
        publish();
        color = styleProjection().color;
      },
    };
  });
}

async function exerciseComposite(browser, target, source) {
  const bundle = await bundleGenerated(target, source, {
    mount: compositeMount,
    client: compositeClient,
    namespace: `composite-${target}`,
  });
  const page = await browser.newPage(),
    errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  try {
    await page.addScriptTag({ content: bundle.outputFiles[0].text });
    const trace = await page.evaluate(compositeTrace);
    assert.deepEqual(errors, []);
    return { trace, diagnostics: await page.evaluate(() => window.diagnostics) };
  } finally {
    await page.close();
  }
}

test('fixed gate rejection retains ordinary inputs and appearance through composite actions', async (t) => {
  const ir = authoredFlutterCompositeSource().component,
    expected = await compositeReference(ir),
    committed = { status: 'committed' };
  assert.deepEqual(expected.initial, ['v1:idle:a', '', true, true]);
  assert.deepEqual(expected.accepted, ['v1:idle:kept', 'green', false, false]);
  assert.deepEqual(expected.rejected, expected.accepted);
  assert.deepEqual(expected.ready.events, [
    {
      chip: { version: 'v1', score: 7, label: 'saved', tokens: ['chip', 'active'] },
      phase: { status: 'ready', count: 1 },
    },
  ]);
  assert.deepEqual(expected.failed.events, [
    {
      chip: { version: 'v1', score: 0, label: 'kept', tokens: ['chip', 'idle'] },
      phase: { status: 'failed', reason: 'boom' },
    },
  ]);
  assert.deepEqual(expected.recovered, ['v1:failed:boom', 'blue', true, true]);
  assert.deepEqual(expected.locked, { result: committed, view: expected.recovered, events: [] });

  const browser = await chromium.launch({ executablePath: process.env.PUI_CHROMIUM_EXECUTABLE });
  t.after(() => browser.close());
  for (const [target, emit] of Object.entries(modernTargets))
    await t.test(target, async () => {
      const generated = emit(ir);
      typecheckNativeModule(generated, target);
      const exercise = (source) => exerciseComposite(browser, target, source);
      assert.deepEqual(await exercise(generated), {
        trace: expected,
        diagnostics: [['invalid-host-value', 'CompositeProbe.gate']],
      });
      const unchecked = generated.replace('$before.gate.kind !== $after.gate.kind', 'false');
      assert.notEqual(unchecked, generated);
      const { trace, diagnostics } = await exercise(unchecked);
      assert.deepEqual(diagnostics, []);
      assert.deepEqual(trace.rejected, ['v1:idle:a', 'red', true, true]);
      assert.equal(trace.failed.events[0].chip.label, 'a');
    });
});
