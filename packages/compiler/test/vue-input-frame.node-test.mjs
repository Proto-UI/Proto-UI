import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import test from 'node:test';
import { Window } from 'happy-dom';
import ts from 'typescript';
import { CodeWriter } from '../src/emit/code-writer.ts';
import { supportsLocalModule } from '../src/emit/typescript-local.ts';
import { analyzeComponent } from '../src/middle.ts';
import { emitVue2 } from '../src/targets/vue2.ts';
import { emitVue3 } from '../src/targets/vue3.ts';
import { authoredBadgeSource } from './fixtures/authoring-source.mjs';
import { typecheckNativeModule } from './fixtures/typecheck-native.mjs';

const require = createRequire(import.meta.url);
const { HostValueError } = require('@proto.ui/compiler/support/values');
const source = { file: 'vue-input-frame.proto.ts', start: 0, end: 1 };
const binding = (id, type = 'text', name = id) => ({ id, name, type, source });
const text = (value) => ({ kind: 'lit', value: { kind: 'text', value } });
const concat = (left, right) => ({ kind: 'bin', op: 'concat', left, right });
const returns = (value) => ({ kind: 'return', value, source });
const behavior = (id, type, phase, body, dependencies = []) => ({
  binding: binding(id, type),
  phase,
  params: [],
  dependencies,
  body,
});

function fixedLastProbe() {
  return {
    version: 6,
    id: 'fixed-last-probe',
    name: 'FixedLastProbe',
    source,
    types: [{ kind: 'presence', value: 'text', source }],
    keys: [],
    externs: [],
    components: [],
    props: [
      { ...binding('marker', 'text'), default: { kind: 'text', value: 'init' } },
      { ...binding('fixed', 'data:0'), controlMode: 'fixed-instance' },
    ],
    consumes: [],
    provides: [],
    fields: [],
    signals: [],
    capabilities: [],
    tasks: [],
    created: [],
    behaviors: [
      behavior('readMarker', 'text', 'pure', [returns({ kind: 'prop', id: 'marker' })], ['marker']),
      behavior(
        'readFixed',
        'text',
        'pure',
        [
          {
            kind: 'let',
            binding: binding('input', 'data:0'),
            value: { kind: 'prop', id: 'fixed' },
            source,
          },
          returns({
            kind: 'cond',
            test: {
              kind: 'bin',
              op: 'eq',
              left: { kind: 'tag', value: { kind: 'ref', id: 'input' }, discriminant: 'kind' },
              right: text('present'),
              operandType: 'text',
            },
            then: { kind: 'field', value: { kind: 'ref', id: 'input' }, field: 'value' },
            else: text('omitted'),
          }),
        ],
        ['fixed']
      ),
      behavior(
        'readPair',
        'text',
        'pure',
        [
          returns(
            concat(
              concat({ kind: 'prop', id: 'marker' }, text(':')),
              { kind: 'call', fn: 'readFixed', args: [] }
            )
          ),
        ],
        ['marker', 'fixed']
      ),
    ],
    projections: [
      { name: 'marker', fn: 'readMarker' },
      { name: 'fixed', fn: 'readFixed' },
      { name: 'pair', fn: 'readPair' },
    ],
    actions: [],
    view: {
      kind: 'element',
      tag: 'span',
      children: [{ kind: 'text', value: 'readPair', source }],
      source,
    },
  };
}

function themeProvider() {
  return {
    version: 6,
    id: 'theme-provider',
    name: 'ThemeProvider',
    source,
    types: [],
    keys: [
      { binding: binding('themeKey', 'text', 'THEME'), debugName: 'theme', exportName: 'THEME' },
    ],
    externs: [],
    components: [],
    props: [
      { ...binding('mode', 'text'), default: { kind: 'text', value: 'light' } },
      { ...binding('density', 'text'), default: { kind: 'text', value: 'compact' } },
    ],
    consumes: [],
    provides: [{ key: 'themeKey', fn: 'providedTheme', source }],
    fields: [],
    signals: [],
    capabilities: [],
    tasks: [],
    created: [],
    behaviors: [
      behavior(
        'providedTheme',
        'text',
        'pure',
        [
          returns(
            concat(
              concat({ kind: 'prop', id: 'mode' }, text(':')),
              { kind: 'prop', id: 'density' }
            )
          ),
        ],
        ['mode', 'density']
      ),
    ],
    projections: [],
    actions: [],
    view: { kind: 'slot', source },
  };
}

function loadModule(code, Vue) {
  const { outputText } = ts.transpileModule(code, {
    compilerOptions: {
      target: ts.ScriptTarget.ES2022,
      module: ts.ModuleKind.CommonJS,
      esModuleInterop: true,
    },
  });
  const module = { exports: {} };
  new Function('require', 'module', 'exports', outputText)(
    (name) => (name === 'vue' ? Vue : require(name)),
    module,
    module.exports
  );
  return module.exports;
}

function stripInputFrame(code, target) {
  if (target === 'vue3') {
    const setupPattern =
      /const publishedProps = shallowRef<typeof props>\(\);\n\s*watchEffect\(\(\) => \{\n\s*publishedProps\.value = \{ \.\.\.props \};\n\s*\}\);\n/;
    assert.match(code, setupPattern, 'vue3 must emit a publishedProps frame');
    let reads = 0;
    const stripped = code.replace(setupPattern, '').replace(/publishedProps\.value!\./g, () => {
      reads++;
      return 'props.';
    });
    assert.ok(reads >= 2, 'vue3 must read multiple inputs from publishedProps');
    return stripped;
  }
  const watchPattern =
    /\$vm\.\$watch\(\$readProps, \$next => \{\n\s*publishedProps\.value = \$next;\n\s*\}\);/;
  assert.match(code, watchPattern, 'vue2 must emit a publishedProps frame watcher');
  const setupPattern =
    /const \$readProps = \(\) => Object\.freeze\(\{[\s\S]*?\}\);\n\s*const publishedProps = Vue\.observable\(\{\n\s*value: \$readProps\(\)\n\s*\}\);\n/;
  assert.match(code, setupPattern, 'vue2 must emit a publishedProps observable frame');
  let reads = 0;
  const stripped = code
    .replace(watchPattern, '')
    .replace(setupPattern, '')
    .replace(/publishedProps\.value\./g, () => {
      reads++;
      return '$vm.';
    });
  assert.ok(reads >= 2, 'vue2 must read multiple inputs from publishedProps');
  return stripped;
}

function withDom(t) {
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

function mountWatchedHandle(window, target, Vue, Component, initial, readHandle) {
  const host = window.document.createElement('main');
  window.document.body.append(host);
  const seen = [];
  const errors = [];
  const reported = [];
  const previousConsoleError = console.error;
  console.error = (error) => reported.push(error);
  if (target === 'vue3') {
    const props = Vue.shallowRef(initial);
    const probeRef = Vue.ref();
    const app = Vue.createApp({
      setup() {
        Vue.watch(
          () => (probeRef.value ? readHandle(probeRef.value) : undefined),
          (value) => {
            if (value !== undefined) seen.push(value);
          },
          { flush: 'sync' }
        );
        return () => Vue.h(Component, { ...props.value, ref: probeRef });
      },
    });
    app.config.errorHandler = (error) => errors.push(error);
    app.mount(host);
    return {
      host,
      seen,
      errors,
      reported,
      handle: probeRef.value,
      dataKeys: null,
      async update(next) {
        props.value = next;
        await Vue.nextTick();
      },
      dispose() {
        try {
          app.unmount();
        } finally {
          host.remove();
          console.error = previousConsoleError;
        }
      },
    };
  }
  const config = {
    errorHandler: Vue.config.errorHandler,
    devtools: Vue.config.devtools,
    productionTip: Vue.config.productionTip,
  };
  Vue.config.errorHandler = (error) => errors.push(error);
  Vue.config.devtools = Vue.config.productionTip = false;
  const vm = new Vue({
    data: () => ({ inputs: initial }),
    render(h) {
      return h(Component, { ref: 'probe', props: this.inputs });
    },
  }).$mount();
  host.append(vm.$el);
  const probe = vm.$refs.probe;
  const handle = probe.handle;
  const stop = vm.$watch(
    () => readHandle(handle),
    (value) => {
      if (value !== undefined) seen.push(value);
    },
    { sync: true, immediate: true }
  );
  return {
    host,
    seen,
    errors,
    reported,
    handle,
    dataKeys: Object.keys(probe.$data),
    async update(next) {
      vm.inputs = next;
      await Vue.nextTick();
    },
    dispose() {
      try {
        stop();
        vm.$destroy();
      } finally {
        host.remove();
        console.error = previousConsoleError;
        Object.assign(Vue.config, config);
      }
    },
  };
}

function mountWatchedContext(window, target, Vue, Provider, THEME, initial) {
  const host = window.document.createElement('main');
  window.document.body.append(host);
  const seen = [];
  const errors = [];
  if (target === 'vue3') {
    const props = Vue.shallowRef(initial);
    const Consumer = Vue.defineComponent({
      name: 'ThemeConsumer',
      setup() {
        const readTheme = Vue.inject(THEME);
        Vue.watch(
          () => readTheme(),
          (value) => seen.push(value),
          { flush: 'sync', immediate: true }
        );
        return () => Vue.h('span', readTheme());
      },
    });
    const app = Vue.createApp({
      render: () => Vue.h(Provider, props.value, { default: () => Vue.h(Consumer) }),
    });
    app.config.errorHandler = (error) => errors.push(error);
    app.mount(host);
    return {
      host,
      seen,
      errors,
      async update(next) {
        props.value = next;
        await Vue.nextTick();
      },
      dispose() {
        try {
          app.unmount();
        } finally {
          host.remove();
        }
      },
    };
  }
  const config = {
    errorHandler: Vue.config.errorHandler,
    devtools: Vue.config.devtools,
    productionTip: Vue.config.productionTip,
  };
  Vue.config.errorHandler = (error) => errors.push(error);
  Vue.config.devtools = Vue.config.productionTip = false;
  const Consumer = Vue.extend({
    name: 'ThemeConsumer',
    inject: { readTheme: { from: THEME } },
    created() {
      this.$watch(
        () => this.readTheme(),
        (value) => seen.push(value),
        { sync: true, immediate: true }
      );
    },
    render(h) {
      return h('span', [this.readTheme()]);
    },
  });
  const vm = new Vue({
    data: () => ({ inputs: initial }),
    render(h) {
      return h(Provider, { props: this.inputs }, [h(Consumer)]);
    },
  }).$mount();
  host.append(vm.$el);
  return {
    host,
    seen,
    errors,
    async update(next) {
      vm.inputs = next;
      await Vue.nextTick();
    },
    dispose() {
      try {
        vm.$destroy();
      } finally {
        host.remove();
        Object.assign(Vue.config, config);
      }
    },
  };
}

test('native Vue input frames keep multi-prop sync observers atomic', async (t) => {
  for (const method of ['line', 'raw', 'capture', 'toString']) {
    t.mock.method(CodeWriter.prototype, method, () => {
      throw new Error('Unexpected legacy emitter for a native Vue input-frame module');
    });
  }

  const window = withDom(t);
  const badgeIr = authoredBadgeSource().component;
  const fixedIr = fixedLastProbe();
  const providerIr = themeProvider();
  const targets = [
    ['vue3', emitVue3, require('vue')],
    ['vue2', emitVue2, require('vue2')],
  ];

  await t.test('sync handle watchers see atomic multi-prop badge updates', async () => {
    for (const [target, emit, Vue] of targets) {
      assert.equal(supportsLocalModule(analyzeComponent(badgeIr, target)), true, target);
      const code = emit(badgeIr);
      typecheckNativeModule(code, target);
      const { AuthoringBadge } = loadModule(code, Vue);
      const mounted = mountWatchedHandle(
        window,
        target,
        Vue,
        AuthoringBadge,
        { label: 'First', tone: 'online' },
        (handle) => `${handle.label}:${handle.tone}`
      );
      try {
        if (target === 'vue2') assert.deepEqual(mounted.dataKeys, []);
        await mounted.update({ label: 'Second', tone: 'offline' });
        await mounted.update({ label: 'Third', tone: 'connecting' });
        assert.deepEqual(
          mounted.seen,
          ['First:online', 'Second:offline', 'Third:connecting'],
          `${target} sync watcher must never observe torn prop pairs`
        );
        assert.equal(mounted.host.textContent, 'Third', target);
        assert.deepEqual(mounted.errors, [], target);
      } finally {
        mounted.dispose();
      }

      if (target === 'vue2') {
        const { AuthoringBadge: UnframedBadge } = loadModule(stripInputFrame(code, target), Vue);
        const torn = mountWatchedHandle(
          window,
          target,
          Vue,
          UnframedBadge,
          { label: 'First', tone: 'online' },
          (handle) => `${handle.label}:${handle.tone}`
        );
        try {
          await torn.update({ label: 'Second', tone: 'offline' });
          assert.ok(
            torn.seen.includes('Second:online'),
            'negative control: removing Vue 2 input frame must expose torn mid-patch props'
          );
        } finally {
          torn.dispose();
        }
      }
    }
  });

  await t.test('fixed-instance rejection stays atomic across earlier props', async () => {
    for (const [target, emit, Vue] of targets) {
      assert.equal(supportsLocalModule(analyzeComponent(fixedIr, target)), true, target);
      const code = emit(fixedIr);
      typecheckNativeModule(code, target);
      const { FixedLastProbe } = loadModule(code, Vue);
      const mounted = mountWatchedHandle(
        window,
        target,
        Vue,
        FixedLastProbe,
        { marker: 'first', fixed: 'present-1' },
        (handle) => handle.pair
      );
      try {
        await mounted.update({ marker: 'second', fixed: 'present-2' });
        assert.deepEqual(mounted.seen, ['first:present-1', 'second:present-2'], target);
        assert.deepEqual(mounted.errors, [], target);

        await mounted.update({ marker: 'leaked', fixed: undefined });
        assert.ok(
          mounted.reported.length >= 1,
          `${target} must report fixed-instance withdrawal through console.error`
        );
        assert.ok(
          mounted.reported.every((error) => error instanceof HostValueError),
          `${target} rejection must report HostValueError`
        );
        assert.deepEqual(
          mounted.errors,
          [],
          `${target} must not route the report through errorHandler`
        );
        assert.deepEqual(
          mounted.seen,
          ['first:present-1', 'second:present-2'],
          `${target} must not accept or notify earlier props from a rejected fixed-instance update`
        );
        assert.equal(mounted.handle.pair, 'second:present-2');
        assert.equal(mounted.host.textContent, 'second:present-2');

        mounted.reported.length = 0;
        await mounted.update({ marker: 'third', fixed: 'present-3' });
        assert.deepEqual(mounted.errors, [], target);
        assert.deepEqual(mounted.reported, [], target);
        assert.deepEqual(
          mounted.seen,
          ['first:present-1', 'second:present-2', 'third:present-3'],
          target
        );
        assert.equal(mounted.host.textContent, 'third:present-3', target);
      } finally {
        mounted.dispose();
      }

      if (target === 'vue2') {
        const { FixedLastProbe: UnframedProbe } = loadModule(stripInputFrame(code, target), Vue);
        const torn = mountWatchedHandle(
          window,
          target,
          Vue,
          UnframedProbe,
          { marker: 'first', fixed: 'present-1' },
          (handle) => handle.pair
        );
        try {
          await torn.update({ marker: 'second', fixed: 'present-2' });
          await torn.update({ marker: 'leaked', fixed: undefined });
          assert.ok(
            torn.seen.includes('second:present-1'),
            'negative control: unframed Vue 2 must observe torn valid prop updates'
          );
          assert.ok(
            torn.seen.includes('leaked:present-2'),
            'negative control: unframed Vue 2 must leak earlier props before fixed-instance check'
          );
        } finally {
          torn.dispose();
        }
      }
    }
  });

  await t.test('multi-prop Context providers publish atomic frames to sync watchers', async () => {
    for (const [target, emit, Vue] of targets) {
      assert.equal(supportsLocalModule(analyzeComponent(providerIr, target)), true, target);
      const code = emit(providerIr);
      typecheckNativeModule(code, target);
      const { ThemeProvider, THEME } = loadModule(code, Vue);
      const mounted = mountWatchedContext(window, target, Vue, ThemeProvider, THEME, {
        mode: 'light',
        density: 'compact',
      });
      try {
        await mounted.update({ mode: 'dark', density: 'comfortable' });
        await mounted.update({ mode: 'high-contrast', density: 'dense' });
        assert.deepEqual(
          mounted.seen,
          ['light:compact', 'dark:comfortable', 'high-contrast:dense'],
          `${target} sync Context watcher must never observe torn provider props`
        );
        assert.equal(mounted.host.textContent, 'high-contrast:dense', target);
        assert.deepEqual(mounted.errors, [], target);
      } finally {
        mounted.dispose();
      }

      const { ThemeProvider: UnframedProvider, THEME: UNFRAMED_THEME } = loadModule(
        stripInputFrame(code, target),
        Vue
      );
      const torn = mountWatchedContext(
        window,
        target,
        Vue,
        UnframedProvider,
        UNFRAMED_THEME,
        { mode: 'light', density: 'compact' }
      );
      try {
        await torn.update({ mode: 'dark', density: 'comfortable' });
        assert.ok(
          torn.seen.includes('dark:compact'),
          `negative control (${target}): removing input frame must expose torn Context values`
        );
      } finally {
        torn.dispose();
      }
    }
  });
});
