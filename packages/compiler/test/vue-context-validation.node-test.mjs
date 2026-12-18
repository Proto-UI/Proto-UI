import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { Window } from 'happy-dom';
import ts from 'typescript';
import { createProtoProgram } from '@proto.ui/compiler/frontend';
import { produceComponentIR } from '@proto.ui/compiler/producer';
import { CodeWriter } from '../src/emit/code-writer.ts';
import { supportsLocalModule } from '../src/emit/typescript-local.ts';
import { analyzeComponent } from '../src/middle.ts';
import { emitVue2 } from '../src/targets/vue2.ts';
import { emitVue3 } from '../src/targets/vue3.ts';
import { typecheckNativeModule } from './fixtures/typecheck-native.mjs';

const require = createRequire(import.meta.url);
const { MissingProviderError } = require('@proto.ui/compiler/support/context');
const { HostValueError } = require('@proto.ui/compiler/support/values');

const entry = fileURLToPath(
  new URL('./fixtures/authoring-equals/parity.proto.ts.txt', import.meta.url)
);
const project = fileURLToPath(
  new URL('./fixtures/authoring-equals/tsconfig.json', import.meta.url)
);

const READERS_SOURCE = `
  import { createContextKey, definePrototype, type Presence, type Result } from '@proto.ui/core/authoring';
  type Item = { readonly details: { readonly label: string; readonly score: number } };
  export const RECORD = createContextKey<Item>('record');
  export const PRESENCE = createContextKey<Presence<Item>>('presence');
  export const RESULT = createContextKey<Result<Item, string>>('result');
  export default definePrototype({
    name: 'value-readers',
    setup(def) {
      const record = def.context.consume(RECORD);
      const presence = def.context.consume(PRESENCE);
      const result = def.context.consume(RESULT);
      const caption = def.derive('caption', (read) => {
        const r = read.get(record),
          p = read.get(presence),
          t = read.get(result);
        return (
          r.details.label +
          '|' +
          (p.kind === 'present' ? p.value.details.label : 'omitted') +
          '|' +
          (t.kind === 'ok' ? t.value.details.label : t.error)
        );
      });
      def.expose.state('record', record);
      def.expose.state('presence', presence);
      def.expose.state('result', result);
      def.expose.state('caption', caption);
      return (view) => view.el('span', {}, [view.get(caption)]);
    },
  });
`;

const ACTION_READER_SOURCE = `
  import { createContextKey, definePrototype } from '@proto.ui/core/authoring';
  export const LEVEL = createContextKey<string>('level');
  export default definePrototype({
    name: 'action-context-reader',
    setup(def) {
      const level = def.context.consume(LEVEL);
      const last = def.state.define<string>('last', { initialize: () => 'idle' });
      const pull = def.action('pull', (run) => {
        run.set(last, run.get(level));
      });
      def.expose.state('last', last);
      def.expose.action('pull', pull);
      return (view) => view.el('span', {}, [view.get(last)]);
    },
  });
`;

function compileIR(sourceText, publicName) {
  const program = createProtoProgram({
    rootNames: [entry],
    project,
    sourceOverrides: { [entry]: sourceText },
  });
  const result = produceComponentIR(program, { fileName: entry, publicName });
  assert.equal(result.status, 'produced', JSON.stringify(result.diagnostics));
  return result.component;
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

function makeCell(target, Vue, initial) {
  if (target === 'vue3') {
    const ref = Vue.shallowRef(initial);
    return {
      read: () => ref.value,
      set(next) {
        ref.value = next;
      },
    };
  }
  const signal = Vue.observable({ version: 0 });
  let current = initial;
  return {
    read: () => {
      void signal.version;
      return current;
    },
    set(next) {
      current = next;
      signal.version++;
    },
  };
}

function mountWithProviders(window, target, Vue, Component, entries) {
  const host = window.document.createElement('main');
  window.document.body.append(host);
  const errors = [];
  if (target === 'vue3') {
    const ref = Vue.ref();
    const app = Vue.createApp({
      setup() {
        if (entries) {
          for (const [key, value] of entries) Vue.provide(key, value);
        }
        return () => Vue.h(Component, { ref });
      },
    });
    app.config.errorHandler = (error) => errors.push(error);
    app.config.warnHandler = () => {};
    app.mount(host);
    return {
      host,
      errors,
      handle: () => ref.value,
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
    warnHandler: Vue.config.warnHandler,
    productionTip: Vue.config.productionTip,
    devtools: Vue.config.devtools,
  };
  let disposed = false;
  Vue.config.errorHandler = (error) => {
    if (!disposed) errors.push(error);
  };
  Vue.config.warnHandler = () => {};
  Vue.config.productionTip = Vue.config.devtools = false;
  const vm = new Vue({
    ...(entries
      ? {
          provide() {
            const map = {};
            for (const [key, value] of entries) map[key] = value;
            return map;
          },
        }
      : {}),
    render: (h) => h('section', [h(Component, { ref: 'probe' })]),
  }).$mount();
  if (vm.$el) host.append(vm.$el);
  return {
    host,
    errors,
    handle: () => vm.$refs.probe?.handle,
    dispose() {
      disposed = true;
      try {
        vm.$destroy();
      } finally {
        host.remove();
        Object.assign(Vue.config, config);
      }
    },
  };
}

function downgradeToRequireProvider(code) {
  return code
    .replace(
      'import { requireContextReader } from "@proto.ui/compiler/support/context";',
      'import { requireProvider } from "@proto.ui/compiler/support/context";'
    )
    .replace(
      /requireContextReader\((inject\([^,\n]+, undefined\)|[^,\n]+), ("(?:[^"\\]|\\.)*"), ("(?:[^"\\]|\\.)*"), \$contextValue => [^\n]+\);/g,
      'requireProvider($1, $2, $3);'
    );
}

function assertHostValueError(error, expectedOrigin) {
  assert.ok(error instanceof HostValueError, `expected HostValueError, got ${String(error)}`);
  assert.equal(error.code, 'invalid-host-value');
  assert.equal(error.origin, expectedOrigin);
  return true;
}

function assertMissingProvider(errors, target, debugName, origin) {
  if (target === 'vue3') assert.equal(errors.length, 1);
  else assert.ok(errors.length >= 1, 'Vue 2 should report MissingProviderError on mount');
  const [first] = errors;
  assert.ok(
    first instanceof MissingProviderError,
    `expected MissingProviderError, got ${String(first)}`
  );
  assert.equal(first.code, 'missing-provider');
  assert.equal(first.debugName, debugName);
  assert.equal(first.origin, origin);
}

test('native Vue Context readers validate host values and eagerly enforce required providers', async (t) => {
  for (const method of ['line', 'raw', 'capture', 'toString']) {
    t.mock.method(CodeWriter.prototype, method, () => {
      throw new Error('Unexpected legacy emitter for a native Vue Context module');
    });
  }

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

  const readersIR = compileIR(READERS_SOURCE, 'Readers');
  const actionIR = compileIR(ACTION_READER_SOURCE, 'ActionReader');
  const item = (label, score) => ({ details: { label, score } });

  for (const [target, emit] of [
    ['vue3', emitVue3],
    ['vue2', emitVue2],
  ]) {
    await t.test(target, async () => {
      assert.equal(supportsLocalModule(analyzeComponent(readersIR, target)), true);
      assert.equal(supportsLocalModule(analyzeComponent(actionIR, target)), true);

      const readersCode = emit(readersIR);
      const actionCode = emit(actionIR);
      typecheckNativeModule(readersCode, target);
      typecheckNativeModule(actionCode, target);

      const Vue = require(target === 'vue2' ? 'vue2' : 'vue');

      // 1. Valid record/Presence/Result values, -0/NaN preservation, deep freeze, and HostValueError checks.
      {
        const { RECORD, PRESENCE, RESULT, Readers } = loadModule(readersCode, Vue);
        const rawRecord = item('record', -0);
        const record = makeCell(target, Vue, rawRecord);
        const presence = makeCell(target, Vue, { kind: 'present', value: item('present', NaN) });
        const result = makeCell(target, Vue, { kind: 'ok', value: item('ok', 3) });
        const mounted = mountWithProviders(window, target, Vue, Readers, [
          [RECORD, record.read],
          [PRESENCE, presence.read],
          [RESULT, result.read],
        ]);
        try {
          await Vue.nextTick();
          assert.deepEqual(mounted.errors, []);
          assert.equal(mounted.host.textContent, 'record|present|ok');

          const snapRecord = mounted.handle().record;
          const snapPresence = mounted.handle().presence;
          const snapResult = mounted.handle().result;
          assert.ok(Object.is(snapRecord.details.score, -0));
          assert.ok(Number.isNaN(snapPresence.value.details.score));
          for (const value of [snapRecord, snapPresence.value, snapResult.value]) {
            assert.ok(Object.isFrozen(value) && Object.isFrozen(value.details));
          }
          // Host mutation after read cannot mutate the frozen snapshot already returned.
          rawRecord.details.label = 'mutated';
          assert.equal(snapRecord.details.label, 'record');
          rawRecord.details.label = 'record';

          presence.set({ kind: 'omitted' });
          result.set({ kind: 'err', error: 'refused' });
          await Vue.nextTick();
          assert.deepEqual(mounted.errors, []);
          assert.equal(mounted.host.textContent, 'record|omitted|refused');

          // Synchronous HostValueError checks on malformed records, lone surrogates, and invalid tags.
          for (const [cell, accessor, badValue, expectedOrigin, restore] of [
            [
              record,
              () => mounted.handle().record,
              item('bad', '3'),
              'Context "record".details.score',
              rawRecord,
            ],
            [
              record,
              () => mounted.handle().record,
              item('\uD800', 1),
              'Context "record".details.label',
              rawRecord,
            ],
            [
              presence,
              () => mounted.handle().presence,
              { kind: 'present', value: item('bad', '3') },
              'Context "presence".value.details.score',
              { kind: 'omitted' },
            ],
            [
              presence,
              () => mounted.handle().presence,
              { kind: 'invalid' },
              'Context "presence"',
              { kind: 'omitted' },
            ],
            [
              result,
              () => mounted.handle().result,
              { kind: 'ok', value: item('bad', '3') },
              'Context "result".value.details.score',
              { kind: 'err', error: 'refused' },
            ],
            [
              result,
              () => mounted.handle().result,
              { kind: 'invalid' },
              'Context "result"',
              { kind: 'err', error: 'refused' },
            ],
            [
              result,
              () => mounted.handle().result,
              { kind: 'err', error: '\uD800' },
              'Context "result".error',
              { kind: 'err', error: 'refused' },
            ],
          ]) {
            cell.set(badValue);
            assert.throws(accessor, (error) => assertHostValueError(error, expectedOrigin));
            cell.set(restore);
          }
          await Vue.nextTick();
          assert.deepEqual(mounted.errors, []);

          // Render-time reactive read rejects a lone surrogate and never renders corrupt text.
          record.set(item('\uD800', 1));
          await Vue.nextTick();
          assert.equal(mounted.errors.length, 1);
          assertHostValueError(mounted.errors[0], 'Context "record".details.label');
          // Vue 3 replaces a throwing render with a comment; Vue 2 keeps the previous vnode.
          assert.equal(mounted.host.textContent, target === 'vue3' ? '' : 'record|omitted|refused');
        } finally {
          mounted.dispose();
        }
      }

      // 2. Action-only Context reader: eager MissingProviderError at mount & action-time value checks.
      {
        const { LEVEL, ActionReader } = loadModule(actionCode, Vue);
        for (const entries of [
          null,
          [[Symbol('level'), () => 'other']],
          [[LEVEL, undefined]],
          [[LEVEL, null]],
          [[LEVEL, 'not-a-fn']],
        ]) {
          const failed = mountWithProviders(window, target, Vue, ActionReader, entries);
          try {
            assertMissingProvider(failed.errors, target, 'level', 'ActionReader.level');
          } finally {
            failed.dispose();
          }
        }

        const level = makeCell(target, Vue, 'first');
        const mounted = mountWithProviders(window, target, Vue, ActionReader, [
          [LEVEL, level.read],
        ]);
        try {
          await Vue.nextTick();
          assert.deepEqual(mounted.errors, []);
          assert.equal(mounted.host.textContent, 'idle');
          assert.equal(mounted.handle().last, 'idle');

          assert.equal(mounted.handle().pull().status, 'committed');
          assert.equal(mounted.handle().last, 'first');
          await Vue.nextTick();
          assert.equal(mounted.host.textContent, 'first');

          level.set('second');
          assert.equal(mounted.handle().pull().status, 'committed');
          assert.equal(mounted.handle().last, 'second');
          await Vue.nextTick();
          assert.equal(mounted.host.textContent, 'second');

          for (const bad of ['\uD800', 42]) {
            level.set(bad);
            assert.throws(
              () => mounted.handle().pull(),
              (error) => assertHostValueError(error, 'Context "level"')
            );
            assert.equal(mounted.handle().last, 'second');
          }
          await Vue.nextTick();
          assert.deepEqual(mounted.errors, []);
          assert.equal(mounted.host.textContent, 'second');
        } finally {
          mounted.dispose();
        }
      }

      // 3. Negative control: downgrading requireContextReader to requireProvider drops host value
      //    validation, deep freezing, and non-function provider rejection.
      {
        const unvalidatedReaders = downgradeToRequireProvider(readersCode);
        assert.notEqual(unvalidatedReaders, readersCode);
        assert.equal(unvalidatedReaders.includes('requireContextReader'), false);

        const { RECORD, PRESENCE, RESULT, Readers } = loadModule(unvalidatedReaders, Vue);
        const rawBad = item('\uD800', '3');
        const mounted = mountWithProviders(window, target, Vue, Readers, [
          [RECORD, () => rawBad],
          [PRESENCE, () => ({ kind: 'omitted' })],
          [RESULT, () => ({ kind: 'err', error: 'refused' })],
        ]);
        try {
          await Vue.nextTick();
          assert.deepEqual(mounted.errors, []);
          const leaked = mounted.handle().record;
          assert.equal(Object.isFrozen(leaked), false);
          assert.equal(leaked.details.score, '3');
          assert.equal(mounted.host.textContent, '\uD800|omitted|refused');
          rawBad.details.label = 'mutated';
          assert.equal(leaked.details.label, 'mutated');
        } finally {
          mounted.dispose();
        }

        const unvalidatedAction = downgradeToRequireProvider(actionCode);
        assert.notEqual(unvalidatedAction, actionCode);
        assert.equal(unvalidatedAction.includes('requireContextReader'), false);
        const { LEVEL, ActionReader } = loadModule(unvalidatedAction, Vue);
        const badProvider = mountWithProviders(window, target, Vue, ActionReader, [
          [LEVEL, 'not-a-fn'],
        ]);
        try {
          await Vue.nextTick();
          assert.deepEqual(badProvider.errors, []);
          assert.throws(
            () => badProvider.handle().pull(),
            (error) =>
              error instanceof TypeError &&
              !(error instanceof MissingProviderError) &&
              error.code === undefined
          );
        } finally {
          badProvider.dispose();
        }
      }

      // 4. Vue 2 negative control: reverting to lazy inject default allows an action-only Context
      //    consumer to mount silently with no provider until the action runs.
      if (target === 'vue2') {
        const lazyVue2 = actionCode
          .replace(
            'import { requireContextReader } from "@proto.ui/compiler/support/context";',
            'import { missingProvider } from "@proto.ui/compiler/support/context";'
          )
          .replace(
            /(from: LEVEL,\n\s+)default: undefined/,
            '$1default: () => missingProvider("level", "ActionReader.level")'
          )
          .replace(
            /const context_level = requireContextReader\(\$vm\.context_level_2, [^\n]+\);/,
            'const context_level = $vm.context_level_2;'
          );
        assert.notEqual(lazyVue2, actionCode);
        assert.equal(lazyVue2.includes('requireContextReader'), false);
        assert.ok(
          lazyVue2.includes('default: () => missingProvider("level", "ActionReader.level")')
        );
        const { ActionReader } = loadModule(lazyVue2, Vue);
        const silent = mountWithProviders(window, target, Vue, ActionReader, null);
        try {
          await Vue.nextTick();
          assert.deepEqual(silent.errors, []);
          assert.equal(silent.host.textContent, 'idle');
          assert.equal(silent.handle().last, 'idle');
          assert.throws(
            () => silent.handle().pull(),
            (error) => error instanceof MissingProviderError && error.code === 'missing-provider'
          );
        } finally {
          silent.dispose();
        }
      }
    });
  }
});
