import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import test from 'node:test';
import { Window } from 'happy-dom';
import { localModuleBlocker } from '../src/targets/typescript-admission.ts';
import { analyzeComponent } from '../src/middle.ts';
import { emitVue2 } from '../src/targets/vue2.ts';
import { emitVue3 } from '../src/targets/vue3.ts';
import { typecheckNativeModule } from './fixtures/typecheck-native.mjs';
import { loadGenerated } from './fixtures/load-generated.mjs';

const require = createRequire(import.meta.url);
const source = { file: 'vue-context-teardown.proto.ts', start: 0, end: 1 };
const bind = (id, type = 'text', name = id) => ({ id, name, type, source });
const text = (value) => ({ kind: 'lit', value: { kind: 'text', value } });
const ref = (kind, id) => ({ kind, id });
const context = (id) => ({ kind: 'context', id });
const call = (fn, ...args) => ({ kind: 'call', fn, args });
const concat = (left, right) => ({ kind: 'bin', op: 'concat', left, right });
const ret = (value) =>
  value === undefined ? { kind: 'return', source } : { kind: 'return', value, source };
const set = (target, value) => ({ kind: 'set', target, value, source });
const emit = (target, value) => ({ kind: 'emit', target, value, source });
const beh = (id, type, phase, dependencies, body, params = []) => ({
  binding: bind(id, type),
  phase,
  dependencies,
  body,
  params,
});
const read = (id, type, dependencies, value, phase = 'pure') =>
  beh(id, type, phase, dependencies, [ret(value)]);

const emptyBase = {
  version: 6,
  source,
  types: [],
  keys: [],
  externs: [],
  components: [],
  props: [],
  consumes: [],
  provides: [],
  fields: [],
  signals: [],
  capabilities: [],
  tasks: [],
  created: [],
  actions: [],
  projections: [],
};

function consumerProgram() {
  const key = bind('ctxKey', 'text', 'CTX');
  const ctx = bind('ctx', 'text');
  return {
    rootSurface: {
      resolution: { kind: 'host' },
      layout: {
        kind: 'explicit',
        targets: {
          react: 'block',
          vue3: 'block',
          vue2: 'block',
          'web-components': 'block',
          gpui: 'box',
          flutter: 'box',
        },
      },
      source,
    },
    ...emptyBase,
    id: 'context-teardown-consumer',
    name: 'ContextTeardownConsumer',
    keys: [{ binding: key, debugName: 'ctx', exportName: 'CTX' }],
    consumes: [{ key: key.id, binding: ctx }],
    signals: [bind('closed', 'text')],
    projections: [{ name: 'current', fn: 'currentCtx' }],
    unmounted: ['cleanup'],
    behaviors: [
      read('currentCtx', 'text', [ctx.id], context(ctx.id)),
      beh('cleanup', 'unit', 'action', [ctx.id], [emit('closed', context(ctx.id)), ret()]),
    ],
    view: {
      kind: 'element',
      tag: 'span',
      children: [{ kind: 'text', value: 'currentCtx', source }],
      source,
    },
  };
}

function fixedProviderProgram() {
  const key = bind('ctxKey', 'text', 'CTX');
  return {
    rootSurface: {
      resolution: { kind: 'host' },
      layout: {
        kind: 'explicit',
        targets: {
          react: 'block',
          vue3: 'block',
          vue2: 'block',
          'web-components': 'block',
          gpui: 'box',
          flutter: 'box',
        },
      },
      source,
    },
    ...emptyBase,
    id: 'fixed-context-provider',
    name: 'FixedProvider',
    types: [{ kind: 'presence', value: 'bool', source }],
    keys: [{ binding: key, debugName: 'ctx', exportName: 'CTX' }],
    props: [{ ...bind('active', 'data:0'), controlMode: 'fixed-instance' }, bind('label', 'text')],
    fields: [{ kind: 'state', binding: bind('step', 'text'), init: 'initStep' }],
    signals: [bind('activeChange', 'bool')],
    controlled: [{ prop: 'active', signal: 'activeChange', source }],
    provides: [{ key: key.id, fn: 'providedValue', source }],
    actions: [{ name: 'advance', fn: 'advance' }],
    projections: [{ name: 'summary', fn: 'providedValue' }],
    behaviors: [
      read('initStep', 'text', [], text('s0'), 'init'),
      beh(
        'activeText',
        'text',
        'pure',
        ['active'],
        [
          {
            kind: 'match',
            mode: 'presence',
            value: ref('prop', 'active'),
            source,
            cases: [
              {
                tag: 'present',
                binding: bind('flag', 'bool'),
                body: [
                  {
                    kind: 'if',
                    test: ref('ref', 'flag'),
                    source,
                    then: [ret(text('on'))],
                    else: [ret(text('off'))],
                  },
                ],
              },
              {
                tag: 'omitted',
                body: [ret(text('unset'))],
              },
            ],
          },
        ]
      ),
      read(
        'providedValue',
        'text',
        ['label', 'active', 'step'],
        concat(
          concat(concat(ref('prop', 'label'), text(':')), concat(call('activeText'), text(':'))),
          ref('state', 'step')
        )
      ),
      beh(
        'advance',
        'unit',
        'action',
        [],
        [
          set('step', ref('ref', 'nextStep')),
          emit('activeChange', ref('ref', 'nextActive')),
          ret(),
        ],
        [bind('nextStep', 'text'), bind('nextActive', 'bool')]
      ),
    ],
    view: {
      kind: 'element',
      tag: 'div',
      children: [{ kind: 'slot', source }],
      source,
    },
  };
}

function dynamicProviderProgram() {
  const key = bind('ctxKey', 'text', 'CTX');
  return {
    rootSurface: {
      resolution: { kind: 'host' },
      layout: {
        kind: 'explicit',
        targets: {
          react: 'block',
          vue3: 'block',
          vue2: 'block',
          'web-components': 'block',
          gpui: 'box',
          flutter: 'box',
        },
      },
      source,
    },
    ...emptyBase,
    id: 'dynamic-context-provider',
    name: 'DynamicProvider',
    types: [{ kind: 'presence', value: 'text', source }],
    keys: [{ binding: key, debugName: 'ctx', exportName: 'CTX' }],
    props: [{ ...bind('selection', 'data:0'), controlMode: 'dynamic' }, bind('marker', 'text')],
    fields: [{ kind: 'state', binding: bind('accepted', 'text'), init: 'initAccepted' }],
    signals: [bind('request', 'text')],
    controlled: [{ prop: 'selection', local: 'accepted', signal: 'request', source }],
    provides: [{ key: key.id, fn: 'providedValue', source }],
    actions: [{ name: 'choose', fn: 'choose' }],
    projections: [{ name: 'summary', fn: 'providedValue' }],
    behaviors: [
      read('initAccepted', 'text', [], text('init'), 'init'),
      read('label', 'text', ['accepted'], ref('state', 'accepted')),
      read(
        'providedValue',
        'text',
        ['marker', 'accepted'],
        concat(concat(ref('prop', 'marker'), text(':')), ref('state', 'accepted'))
      ),
      beh(
        'choose',
        'text',
        'action',
        ['accepted'],
        [emit('request', ref('ref', 'candidate')), ret(call('label'))],
        [bind('candidate', 'text')]
      ),
    ],
    view: {
      kind: 'element',
      tag: 'div',
      children: [{ kind: 'slot', source }],
      source,
    },
  };
}

function relayProgram() {
  const outerKey = bind('outerKey', 'text', 'OUTER');
  const innerKey = bind('innerKey', 'text', 'INNER');
  const outer = bind('outer', 'text');
  return {
    rootSurface: {
      resolution: { kind: 'host' },
      layout: {
        kind: 'explicit',
        targets: {
          react: 'block',
          vue3: 'block',
          vue2: 'block',
          'web-components': 'block',
          gpui: 'box',
          flutter: 'box',
        },
      },
      source,
    },
    ...emptyBase,
    id: 'context-relay',
    name: 'ContextRelay',
    keys: [
      { binding: outerKey, debugName: 'outer', exportName: 'OUTER' },
      { binding: innerKey, debugName: 'inner', exportName: 'INNER' },
    ],
    consumes: [{ key: outerKey.id, binding: outer }],
    provides: [{ key: innerKey.id, fn: 'relayedValue', source }],
    fields: [{ kind: 'state', binding: bind('tag', 'text'), init: 'initTag' }],
    actions: [{ name: 'rename', fn: 'rename' }],
    projections: [{ name: 'relayed', fn: 'relayedValue' }],
    behaviors: [
      read('initTag', 'text', [], text('r0'), 'init'),
      read(
        'relayedValue',
        'text',
        [outer.id, 'tag'],
        concat(concat(context(outer.id), text('/')), ref('state', 'tag'))
      ),
      beh(
        'rename',
        'unit',
        'action',
        [],
        [set('tag', ref('ref', 'nextTag')), ret()],
        [bind('nextTag', 'text')]
      ),
    ],
    view: {
      kind: 'element',
      tag: 'div',
      children: [{ kind: 'slot', source }],
      source,
    },
  };
}

function emitNative(ir, target) {
  assert.equal(
    localModuleBlocker(analyzeComponent(ir, target)),
    undefined,
    `${target} ${ir.name} must admit on the native local path`
  );
  return target === 'vue2' ? emitVue2(ir) : emitVue3(ir);
}

function mutateProviderToReleasedOwner(generated, label) {
  let count = 0;
  const mutated = generated.replace(/const \$inputs = \$publishedInputs\(\);/g, () => {
    count++;
    return 'const $inputs = $owner.read();';
  });
  assert.equal(count, 1, `${label}: expected one provided Context input read`);
  return mutated;
}

const loadModule = (text, Vue) => loadGenerated(text, { vue: Vue });

function bridgeContext(target, Vue, fromKey, toKey) {
  if (target === 'vue3') {
    return Vue.defineComponent({
      name: 'ContextBridge',
      setup(_, { slots }) {
        Vue.provide(toKey, Vue.inject(fromKey));
        return () => slots.default?.();
      },
    });
  }
  return Vue.extend({
    name: 'ContextBridge',
    inject: { source: { from: fromKey } },
    provide() {
      return { [toKey]: this.source };
    },
    render(h) {
      return h('div', this.$slots.default);
    },
  });
}

function setupDom(t) {
  const window = new Window({ url: 'http://localhost/' });
  const names = [
    'window',
    'document',
    'HTMLElement',
    'Element',
    'SVGElement',
    'CustomEvent',
    'Node',
    'navigator',
  ];
  const descriptors = new Map(
    names.map((name) => [name, Object.getOwnPropertyDescriptor(globalThis, name)])
  );
  for (const name of names) {
    Object.defineProperty(globalThis, name, {
      configurable: true,
      value: name === 'window' ? window : window[name],
    });
  }
  t.after(async () => {
    await window.happyDOM.close();
    for (const [name, descriptor] of descriptors) {
      if (descriptor) Object.defineProperty(globalThis, name, descriptor);
      else delete globalThis[name];
    }
  });
  return window;
}

async function flush(Vue) {
  await Vue.nextTick();
  await Vue.nextTick();
}

async function captureConsoleErrors(fn) {
  const original = console.error;
  const reported = [];
  console.error = (...args) => reported.push(args[0]);
  try {
    await fn();
    return reported;
  } finally {
    console.error = original;
  }
}

function mountProviderTree({
  window,
  target,
  Vue,
  Provider,
  providerKey,
  Consumer,
  consumerKey,
  initialProps,
  vue3Listeners,
  vue2Listeners,
  relay,
}) {
  const host = window.document.createElement('main');
  window.document.body.append(host);
  const closed = [];
  const errors = [];
  let providerHandle;
  let relayHandle;
  let consumerHandle;
  let setProps;
  let hide;
  let cleanup;

  const Bridge1 = bridgeContext(target, Vue, providerKey, relay ? relay.outerKey : consumerKey);
  const Bridge2 = relay ? bridgeContext(target, Vue, relay.innerKey, consumerKey) : undefined;

  if (target === 'vue3') {
    const shown = Vue.ref(true);
    const propsRef = Vue.ref({ ...initialProps });
    const providerRef = Vue.ref();
    const relayRef = Vue.ref();
    const consumerRef = Vue.ref();
    const app = Vue.createApp({
      render: () =>
        shown.value
          ? Vue.h(
              Provider,
              { ...propsRef.value, ...vue3Listeners, ref: providerRef },
              {
                default: () =>
                  Vue.h(Bridge1, null, {
                    default: () =>
                      relay
                        ? Vue.h(
                            relay.Component,
                            { ref: relayRef },
                            {
                              default: () =>
                                Vue.h(Bridge2, null, {
                                  default: () =>
                                    Vue.h(Consumer, {
                                      ref: consumerRef,
                                      onClosed: (value) => closed.push(value),
                                    }),
                                }),
                            }
                          )
                        : Vue.h(Consumer, {
                            ref: consumerRef,
                            onClosed: (value) => closed.push(value),
                          }),
                  }),
              }
            )
          : null,
    });
    app.config.errorHandler = (error) => errors.push(error);
    app.mount(host);
    providerHandle = providerRef.value;
    relayHandle = relayRef.value;
    consumerHandle = consumerRef.value;
    setProps = (next) => {
      propsRef.value = { ...next };
    };
    hide = () => {
      shown.value = false;
    };
    cleanup = () => {
      app.unmount();
      host.remove();
    };
  } else {
    const previous = {
      devtools: Vue.config.devtools,
      productionTip: Vue.config.productionTip,
      errorHandler: Vue.config.errorHandler,
    };
    Vue.config.devtools = false;
    Vue.config.productionTip = false;
    Vue.config.errorHandler = (error) => errors.push(error);
    const vm = new Vue({
      data: () => ({ shown: true, props: { ...initialProps } }),
      render(h) {
        if (!this.shown) return h('section');
        const consumer = h(Consumer, {
          ref: 'consumer',
          on: { closed: (value) => closed.push(value) },
        });
        const inner = relay
          ? h(relay.Component, { ref: 'relay' }, [h(Bridge2, [consumer])])
          : consumer;
        return h('section', [
          h(Provider, { ref: 'provider', props: { ...this.props }, on: vue2Listeners }, [
            h(Bridge1, [inner]),
          ]),
        ]);
      },
    }).$mount();
    host.append(vm.$el);
    providerHandle = vm.$refs.provider.handle;
    relayHandle = relay ? vm.$refs.relay.handle : undefined;
    consumerHandle = vm.$refs.consumer.handle;
    setProps = (next) => {
      vm.props = { ...next };
    };
    hide = () => {
      vm.shown = false;
    };
    cleanup = () => {
      vm.$destroy();
      host.remove();
      Object.assign(Vue.config, previous);
    };
  }

  return {
    host,
    closed,
    errors,
    providerHandle,
    relayHandle,
    consumerHandle,
    setProps,
    hide,
    cleanup,
  };
}

test('native Vue 3 and Vue 2 owned Context providers keep accepted inputs readable during descendant unmount', async (t) => {
  const window = setupDom(t);
  const fixedIr = fixedProviderProgram();
  const dynamicIr = dynamicProviderProgram();
  const relayIr = relayProgram();
  const consumerIr = consumerProgram();

  for (const target of ['vue3', 'vue2']) {
    await t.test(target, async (t) => {
      const Vue = require(target === 'vue2' ? 'vue2' : 'vue');
      const fixedSource = emitNative(fixedIr, target);
      const dynamicSource = emitNative(dynamicIr, target);
      const relaySource = emitNative(relayIr, target);
      const consumerSource = emitNative(consumerIr, target);
      typecheckNativeModule([fixedSource, dynamicSource, relaySource, consumerSource], target);

      const fixedMod = loadModule(fixedSource, Vue);
      const fixedMutatedMod = loadModule(
        mutateProviderToReleasedOwner(fixedSource, `${target} FixedProvider`),
        Vue
      );
      const dynamicMod = loadModule(dynamicSource, Vue);
      const dynamicMutatedMod = loadModule(
        mutateProviderToReleasedOwner(dynamicSource, `${target} DynamicProvider`),
        Vue
      );
      const relayMod = loadModule(relaySource, Vue);
      const relayMutatedMod = loadModule(
        mutateProviderToReleasedOwner(relaySource, `${target} ContextRelay`),
        Vue
      );
      const consumerMod = loadModule(consumerSource, Vue);

      await t.test(
        'fixed-instance provider preserves signal/model, rejects mode switch, and serves teardown Context',
        async () => {
          const signals = [];
          const modelUpdates = [];
          if (target === 'vue2') {
            assert.deepEqual(fixedMod.FixedProvider.options.model, {
              prop: 'active',
              event: 'active-change',
            });
          }
          const tree = mountProviderTree({
            window,
            target,
            Vue,
            Provider: fixedMod.FixedProvider,
            providerKey: fixedMod.CTX,
            Consumer: consumerMod.ContextTeardownConsumer,
            consumerKey: consumerMod.CTX,
            initialProps: { active: true, label: 'v1' },
            vue3Listeners: {
              onActiveChange: (value) => signals.push(value),
              'onUpdate:active': (value) => modelUpdates.push(value),
            },
            vue2Listeners: {
              'active-change': (value) => signals.push(value),
            },
          });
          try {
            assert.equal(tree.providerHandle.summary, 'v1:on:s0');
            assert.equal(tree.consumerHandle.current, 'v1:on:s0');
            assert.equal(tree.host.textContent, 'v1:on:s0');

            assert.equal(tree.providerHandle.advance('s1', false).status, 'committed');
            await flush(Vue);
            assert.deepEqual(signals, [false]);
            if (target === 'vue3') assert.deepEqual(modelUpdates, [false]);
            assert.equal(tree.providerHandle.summary, 'v1:on:s1');
            assert.equal(tree.consumerHandle.current, 'v1:on:s1');
            assert.equal(tree.host.textContent, 'v1:on:s1');

            const reported = await captureConsoleErrors(async () => {
              tree.setProps({ active: undefined, label: 'rejected' });
              await flush(Vue);
              assert.equal(tree.providerHandle.summary, 'v1:on:s1');
              assert.equal(tree.consumerHandle.current, 'v1:on:s1');
            });
            assert.equal(reported.length, 1);
            assert.equal(reported[0].name, 'HostValueError');
            assert.equal(reported[0].origin, 'FixedProvider.active');

            tree.setProps({ active: false, label: 'v2' });
            await flush(Vue);
            assert.equal(tree.providerHandle.summary, 'v2:off:s1');
            assert.equal(tree.consumerHandle.current, 'v2:off:s1');
            assert.equal(tree.host.textContent, 'v2:off:s1');

            tree.hide();
            await flush(Vue);
            assert.equal(tree.providerHandle.advance('late', true).status, 'disposed');
            assert.throws(() => tree.providerHandle.summary, {
              name: 'DisposedInstanceError',
              code: 'disposed',
            });
            assert.deepEqual(tree.closed, ['v2:off:s1']);
            assert.deepEqual(tree.errors, []);
          } finally {
            tree.cleanup();
          }

          // Unmounting while a rejected fixed-instance candidate is present still serves
          // the last accepted inputs without double-reporting the HostValueError.
          const rejectedTree = mountProviderTree({
            window,
            target,
            Vue,
            Provider: fixedMod.FixedProvider,
            providerKey: fixedMod.CTX,
            Consumer: consumerMod.ContextTeardownConsumer,
            consumerKey: consumerMod.CTX,
            initialProps: { active: true, label: 'kept' },
            vue3Listeners: {},
            vue2Listeners: {},
          });
          try {
            const reported = await captureConsoleErrors(async () => {
              rejectedTree.setProps({ active: undefined, label: 'dropped' });
              await flush(Vue);
              assert.equal(rejectedTree.consumerHandle.current, 'kept:on:s0');
              rejectedTree.hide();
              await flush(Vue);
            });
            assert.equal(reported.length, 1);
            assert.equal(reported[0].name, 'HostValueError');
            assert.deepEqual(rejectedTree.closed, ['kept:on:s0']);
            assert.deepEqual(rejectedTree.errors, []);
          } finally {
            rejectedTree.cleanup();
          }

          // Negative control: reverting only the provided Context getter to $owner.read()
          // breaks descendant onUnmounted cleanup with DisposedInstanceError.
          const negative = mountProviderTree({
            window,
            target,
            Vue,
            Provider: fixedMutatedMod.FixedProvider,
            providerKey: fixedMutatedMod.CTX,
            Consumer: consumerMod.ContextTeardownConsumer,
            consumerKey: consumerMod.CTX,
            initialProps: { active: true, label: 'v1' },
            vue3Listeners: {},
            vue2Listeners: {},
          });
          try {
            assert.equal(negative.consumerHandle.current, 'v1:on:s0');
            negative.hide();
            await flush(Vue);
            assert.deepEqual(negative.closed, []);
            assert.equal(negative.errors.length, 1);
            assert.equal(negative.errors[0].name, 'DisposedInstanceError');
            assert.equal(negative.errors[0].code, 'disposed');
          } finally {
            negative.cleanup();
          }
        }
      );

      await t.test(
        'dynamic controlled provider preserves atomic cell, model/signal, and teardown Context',
        async () => {
          const signals = [];
          const modelUpdates = [];
          if (target === 'vue2') {
            assert.deepEqual(dynamicMod.DynamicProvider.options.model, {
              prop: 'selection',
              event: 'request',
            });
          }
          const tree = mountProviderTree({
            window,
            target,
            Vue,
            Provider: dynamicMod.DynamicProvider,
            providerKey: dynamicMod.CTX,
            Consumer: consumerMod.ContextTeardownConsumer,
            consumerKey: consumerMod.CTX,
            initialProps: { selection: 'alpha', marker: 'm1' },
            vue3Listeners: {
              onRequest: (value) => signals.push(value),
              'onUpdate:selection': (value) => modelUpdates.push(value),
            },
            vue2Listeners: {
              request: (value) => signals.push(value),
            },
          });
          try {
            assert.equal(tree.providerHandle.summary, 'm1:alpha');
            assert.equal(tree.consumerHandle.current, 'm1:alpha');
            assert.equal(tree.host.textContent, 'm1:alpha');

            assert.deepEqual(tree.providerHandle.choose('beta'), {
              status: 'committed',
              value: 'alpha',
            });
            assert.deepEqual(signals, ['beta']);
            if (target === 'vue3') assert.deepEqual(modelUpdates, ['beta']);

            tree.setProps({ selection: 'beta', marker: 'm2' });
            await flush(Vue);
            assert.equal(tree.providerHandle.summary, 'm2:beta');
            assert.equal(tree.consumerHandle.current, 'm2:beta');
            assert.equal(tree.host.textContent, 'm2:beta');

            tree.setProps({ selection: undefined, marker: 'm3' });
            await flush(Vue);
            assert.equal(tree.providerHandle.summary, 'm3:beta');
            assert.equal(tree.consumerHandle.current, 'm3:beta');
            assert.equal(tree.host.textContent, 'm3:beta');

            tree.hide();
            await flush(Vue);
            assert.equal(tree.providerHandle.choose('late').status, 'disposed');
            assert.throws(() => tree.providerHandle.summary, {
              name: 'DisposedInstanceError',
              code: 'disposed',
            });
            assert.deepEqual(tree.closed, ['m3:beta']);
            assert.deepEqual(tree.errors, []);
          } finally {
            tree.cleanup();
          }

          const negative = mountProviderTree({
            window,
            target,
            Vue,
            Provider: dynamicMutatedMod.DynamicProvider,
            providerKey: dynamicMutatedMod.CTX,
            Consumer: consumerMod.ContextTeardownConsumer,
            consumerKey: consumerMod.CTX,
            initialProps: { selection: 'alpha', marker: 'm1' },
            vue3Listeners: {},
            vue2Listeners: {},
          });
          try {
            negative.setProps({ selection: 'beta', marker: 'm2' });
            await flush(Vue);
            assert.equal(negative.consumerHandle.current, 'm2:beta');
            negative.hide();
            await flush(Vue);
            assert.deepEqual(negative.closed, []);
            assert.equal(negative.errors.length, 1);
            assert.equal(negative.errors[0].name, 'DisposedInstanceError');
            assert.equal(negative.errors[0].code, 'disposed');
          } finally {
            negative.cleanup();
          }
        }
      );

      await t.test(
        'owned Context relay chain stays readable during descendant unmount',
        async () => {
          const tree = mountProviderTree({
            window,
            target,
            Vue,
            Provider: fixedMod.FixedProvider,
            providerKey: fixedMod.CTX,
            Consumer: consumerMod.ContextTeardownConsumer,
            consumerKey: consumerMod.CTX,
            initialProps: { active: true, label: 'v1' },
            vue3Listeners: {},
            vue2Listeners: {},
            relay: {
              Component: relayMod.ContextRelay,
              outerKey: relayMod.OUTER,
              innerKey: relayMod.INNER,
            },
          });
          try {
            assert.equal(tree.relayHandle.relayed, 'v1:on:s0/r0');
            assert.equal(tree.consumerHandle.current, 'v1:on:s0/r0');
            assert.equal(tree.host.textContent, 'v1:on:s0/r0');

            assert.equal(tree.providerHandle.advance('s1', false).status, 'committed');
            assert.equal(tree.relayHandle.rename('r1').status, 'committed');
            tree.setProps({ active: false, label: 'v2' });
            await flush(Vue);
            assert.equal(tree.relayHandle.relayed, 'v2:off:s1/r1');
            assert.equal(tree.consumerHandle.current, 'v2:off:s1/r1');
            assert.equal(tree.host.textContent, 'v2:off:s1/r1');

            tree.hide();
            await flush(Vue);
            assert.equal(tree.providerHandle.advance('late', true).status, 'disposed');
            assert.equal(tree.relayHandle.rename('late').status, 'disposed');
            assert.throws(() => tree.providerHandle.summary, {
              name: 'DisposedInstanceError',
              code: 'disposed',
            });
            assert.throws(() => tree.relayHandle.relayed, {
              name: 'DisposedInstanceError',
              code: 'disposed',
            });
            assert.deepEqual(tree.closed, ['v2:off:s1/r1']);
            assert.deepEqual(tree.errors, []);
          } finally {
            tree.cleanup();
          }

          // Negative control on the relay itself while the outer provider stays fixed.
          const negative = mountProviderTree({
            window,
            target,
            Vue,
            Provider: fixedMod.FixedProvider,
            providerKey: fixedMod.CTX,
            Consumer: consumerMod.ContextTeardownConsumer,
            consumerKey: consumerMod.CTX,
            initialProps: { active: true, label: 'v1' },
            vue3Listeners: {},
            vue2Listeners: {},
            relay: {
              Component: relayMutatedMod.ContextRelay,
              outerKey: relayMutatedMod.OUTER,
              innerKey: relayMutatedMod.INNER,
            },
          });
          try {
            assert.equal(negative.consumerHandle.current, 'v1:on:s0/r0');
            negative.hide();
            await flush(Vue);
            assert.deepEqual(negative.closed, []);
            assert.equal(negative.errors.length, 1);
            assert.equal(negative.errors[0].name, 'DisposedInstanceError');
            assert.equal(negative.errors[0].code, 'disposed');
          } finally {
            negative.cleanup();
          }
        }
      );
    });
  }
});
