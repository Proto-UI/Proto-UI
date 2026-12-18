import assert from 'node:assert/strict';
import { createRequire, registerHooks } from 'node:module';
import test from 'node:test';
import { Window } from 'happy-dom';
import ts from 'typescript';

const require = createRequire(import.meta.url);
const source = { file: 'vue-keyed-composition.proto.ts', start: 0, end: 1 };
const binding = (id, type = 'text', name = id) => ({ id, name, type, source });
const text = (value) => ({ kind: 'lit', value: { kind: 'text', value } });
const ref = (kind, id) => ({ kind, id });
const concat = (left, right) => ({ kind: 'bin', op: 'concat', left, right });
const eqText = (left, right) => ({ kind: 'bin', op: 'eq', left, right, operandType: 'text' });
const set = (target, value) => ({ kind: 'set', target, value, source });
const ret = (value) =>
  value === undefined ? { kind: 'return', source } : { kind: 'return', value, source };
const behavior = (id, type, phase, dependencies, body, params = []) => ({
  binding: binding(id, type),
  phase,
  dependencies,
  params,
  body,
});

const HOSTILE_KEYS = Object.freeze([
  '',
  '__proto__',
  ':__proto__',
  'constructor',
  'toString',
  'a',
  ':a',
  '雪',
]);

function hostileStaticKeyedIR() {
  const leaf = {
    id: 'HostileLeaf',
    name: 'HostileLeaf',
    source,
    props: [],
    consumes: [],
    provides: [],
    fields: [],
    signals: [],
    capabilities: [],
    behaviors: [],
    tasks: [],
    created: [],
    projections: [],
    actions: [],
    view: { kind: 'element', tag: 'span', children: [], source },
  };
  const keyBehaviors = HOSTILE_KEYS.map((key, index) =>
    behavior(`key_${index}`, 'text', 'pure', [], [ret(text(key))])
  );
  return {
    version: 6,
    id: 'HostileStaticOwner',
    name: 'HostileStaticOwner',
    source,
    types: [],
    keys: [],
    externs: [],
    components: [leaf],
    props: [],
    consumes: [],
    provides: [],
    fields: [],
    signals: [],
    capabilities: [],
    behaviors: keyBehaviors,
    tasks: [],
    created: [],
    projections: [],
    actions: [],
    view: {
      kind: 'element',
      tag: 'div',
      source,
      children: keyBehaviors.map((fn) => ({
        kind: 'child',
        component: leaf.id,
        key: fn.binding.id,
        props: [],
        source,
      })),
    },
  };
}

function controlledContextOwnerIR() {
  const leaf = {
    id: 'KeyedContextLeaf',
    name: 'KeyedContextLeaf',
    source,
    props: [],
    consumes: [{ key: 'ctxk:0', binding: binding('shared', 'text'), source }],
    provides: [],
    fields: [
      { kind: 'state', binding: binding('initial', 'text'), init: 'init_initial' },
      { kind: 'state', binding: binding('status', 'text'), init: 'init_status' },
    ],
    signals: [],
    capabilities: [],
    tasks: [{ fn: 'load', policy: 'latest', source }],
    created: [],
    projections: [
      { name: 'initial', fn: 'proj_initial' },
      { name: 'live', fn: 'proj_live' },
      { name: 'status', fn: 'proj_status' },
    ],
    actions: [{ name: 'start', fn: 'start' }],
    behaviors: [
      behavior('init_initial', 'text', 'init', ['shared'], [ret(ref('context', 'shared'))]),
      behavior('init_status', 'text', 'init', [], [ret(text('idle'))]),
      behavior('proj_initial', 'text', 'pure', ['initial'], [ret(ref('state', 'initial'))]),
      behavior('proj_live', 'text', 'pure', ['shared'], [ret(ref('context', 'shared'))]),
      behavior('proj_status', 'text', 'pure', ['status'], [ret(ref('state', 'status'))]),
      behavior(
        'text_leaf',
        'text',
        'pure',
        ['initial', 'shared', 'status'],
        [
          ret(
            concat(
              concat(concat(ref('state', 'initial'), text('|')), ref('context', 'shared')),
              concat(text('|'), ref('state', 'status'))
            )
          ),
        ]
      ),
      behavior(
        'start',
        'unit',
        'action',
        [],
        [{ kind: 'call', fn: 'load', effect: 'start', args: [], source }, ret()]
      ),
      behavior(
        'load',
        'unit',
        'task',
        [],
        [
          set('status', text('loading')),
          { kind: 'await', extern: 'ext_wait', binding: binding('done', 'text'), args: [], source },
          set('status', ref('ref', 'done')),
          ret(),
        ]
      ),
    ],
    view: {
      kind: 'element',
      tag: 'span',
      source,
      children: [{ kind: 'text', value: 'text_leaf', source }],
    },
  };
  return {
    version: 6,
    id: 'ControlledContextOwner',
    name: 'ControlledContextOwner',
    source,
    types: [{ kind: 'presence', value: 'text', source }],
    keys: [
      {
        binding: binding('ctxk:0', 'text', 'SHARED'),
        debugName: 'shared-span',
        exportName: 'SHARED',
        source,
      },
    ],
    externs: [
      {
        binding: binding('ext_wait', 'text', 'waitWork'),
        name: 'fixture.wait-work',
        params: [],
        effect: 'after-state-commit',
        lifetime: 'task',
        async: true,
        targets: ['vue2', 'vue3'],
      },
    ],
    components: [leaf],
    props: [
      { ...binding('value', 'data:0'), controlMode: 'fixed-instance' },
      { ...binding('defaultValue', 'text'), default: { kind: 'text', value: 'init' } },
    ],
    consumes: [],
    provides: [{ key: 'ctxk:0', fn: 'provide_shared', source }],
    fields: [
      { kind: 'state', binding: binding('local', 'text'), init: 'init_local' },
      { kind: 'state', binding: binding('left', 'text'), init: 'init_left' },
      { kind: 'state', binding: binding('right', 'text'), init: 'init_right' },
    ],
    signals: [binding('valueChange', 'text')],
    controlled: [{ prop: 'value', signal: 'valueChange', source }],
    capabilities: [],
    tasks: [],
    created: [],
    projections: [
      { name: 'current', fn: 'proj_current' },
      { name: 'span', fn: 'provide_shared' },
    ],
    actions: [
      { name: 'request', fn: 'request' },
      { name: 'updateBoth', fn: 'updateBoth' },
    ],
    behaviors: [
      behavior('init_local', 'text', 'init', ['defaultValue'], [ret(ref('prop', 'defaultValue'))]),
      behavior('init_left', 'text', 'init', [], [ret(text('a'))]),
      behavior('init_right', 'text', 'init', [], [ret(text('a'))]),
      behavior(
        'provide_shared',
        'text',
        'pure',
        ['left', 'right'],
        [ret(concat(concat(ref('state', 'left'), text(':')), ref('state', 'right')))]
      ),
      behavior(
        'proj_current',
        'text',
        'pure',
        ['value', 'local'],
        [
          {
            kind: 'let',
            binding: binding('input', 'data:0'),
            value: ref('prop', 'value'),
            source,
          },
          ret({
            kind: 'cond',
            test: eqText(
              { kind: 'tag', value: ref('ref', 'input'), discriminant: 'kind' },
              text('present')
            ),
            then: { kind: 'field', value: ref('ref', 'input'), field: 'value' },
            else: ref('state', 'local'),
          }),
        ]
      ),
      behavior(
        'request',
        'unit',
        'action',
        ['value'],
        [
          {
            kind: 'if',
            test: eqText(
              { kind: 'tag', value: ref('prop', 'value'), discriminant: 'kind' },
              text('omitted')
            ),
            then: [set('local', ref('ref', 'next'))],
            else: [],
            source,
          },
          { kind: 'emit', target: 'valueChange', value: ref('ref', 'next'), source },
          ret(),
        ],
        [binding('next', 'text')]
      ),
      behavior(
        'updateBoth',
        'unit',
        'action',
        [],
        [set('left', ref('ref', 'next')), set('right', ref('ref', 'next')), ret()],
        [binding('next', 'text')]
      ),
      behavior('child_key', 'text', 'pure', [], [ret(text('leaf'))]),
    ],
    view: {
      kind: 'element',
      tag: 'div',
      source,
      children: [{ kind: 'child', component: leaf.id, key: 'child_key', props: [], source }],
    },
  };
}

function dynamicContextOwnerIR() {
  const leaf = {
    id: 'KeyedDynamicLeaf',
    name: 'KeyedDynamicLeaf',
    source,
    props: [],
    consumes: [{ key: 'ctxk:0', binding: binding('selected', 'text'), source }],
    provides: [],
    fields: [],
    signals: [],
    capabilities: [],
    tasks: [],
    created: [],
    projections: [{ name: 'seen', fn: 'read_selected' }],
    actions: [],
    behaviors: [
      behavior('read_selected', 'text', 'pure', ['selected'], [ret(ref('context', 'selected'))]),
    ],
    view: {
      kind: 'element',
      tag: 'span',
      source,
      children: [{ kind: 'text', value: 'read_selected', source }],
    },
  };
  return {
    version: 6,
    id: 'DynamicContextOwner',
    name: 'DynamicContextOwner',
    source,
    types: [{ kind: 'presence', value: 'text', source }],
    keys: [
      {
        binding: binding('ctxk:0', 'text', 'SELECTED'),
        debugName: 'dynamic-selection',
        exportName: 'SELECTED',
        source,
      },
    ],
    externs: [],
    components: [leaf],
    props: [{ ...binding('value', 'data:0'), controlMode: 'dynamic' }],
    consumes: [],
    provides: [{ key: 'ctxk:0', fn: 'provide_selected', source }],
    fields: [{ kind: 'state', binding: binding('accepted', 'text'), init: 'init_accepted' }],
    signals: [binding('request', 'text')],
    controlled: [{ prop: 'value', local: 'accepted', signal: 'request', source }],
    capabilities: [],
    tasks: [],
    created: [],
    projections: [{ name: 'current', fn: 'provide_selected' }],
    actions: [],
    behaviors: [
      behavior('init_accepted', 'text', 'init', [], [ret(text('seed'))]),
      behavior('provide_selected', 'text', 'pure', ['accepted'], [ret(ref('state', 'accepted'))]),
      behavior('child_key', 'text', 'pure', [], [ret(text('dyn'))]),
    ],
    view: {
      kind: 'element',
      tag: 'div',
      source,
      children: [{ kind: 'child', component: leaf.id, key: 'child_key', props: [], source }],
    },
  };
}

function loadModule(code, dependencies) {
  const { outputText } = ts.transpileModule(code, {
    compilerOptions: {
      target: ts.ScriptTarget.ES2022,
      module: ts.ModuleKind.CommonJS,
      esModuleInterop: true,
    },
  });
  const module = { exports: {} };
  new Function('require', 'module', 'exports', outputText)(
    (name) => dependencies[name] ?? require(name),
    module,
    module.exports
  );
  return module.exports;
}

function installDom(t) {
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

test('Vue 3 and Vue 2 lower static keyed-leaf composition natively without legacy fallback', async (t) => {
  const legacyUrl = new URL('../src/emit/vue.ts', import.meta.url).href;
  const targetUrl = new URL('../src/targets/vue.ts', import.meta.url).href;
  let targetWired = false;
  const shim =
    'data:text/javascript,' +
    encodeURIComponent(`
      export let calls = 0;
      export function emitVueModule() {
        calls++;
        throw new Error('unexpected legacy vue emission');
      }
    `);
  const hooks = registerHooks({
    resolve(specifier, context, nextResolve) {
      const result = nextResolve(specifier, context);
      if (result.url === legacyUrl && context.parentURL !== shim) {
        if (context.parentURL === targetUrl) targetWired = true;
        return { url: shim, shortCircuit: true };
      }
      return result;
    },
  });
  t.after(() => hooks.deregister());

  const vueTrap = await import(legacyUrl);
  assert.throws(() => vueTrap.emitVueModule(), /unexpected legacy vue emission/);
  assert.equal(vueTrap.calls, 1);

  const { emitVue3 } = await import('@proto.ui/compiler/targets/vue3');
  const { emitVue2 } = await import('@proto.ui/compiler/targets/vue2');
  assert.ok(targetWired, 'guard intercepts the actual Vue target import');

  const { CodeWriter } = await import('../src/emit/code-writer.ts');
  for (const method of ['line', 'raw', 'capture', 'toString']) {
    t.mock.method(CodeWriter.prototype, method, () => {
      throw new Error('CodeWriter was reached by native Vue composition');
    });
  }

  const { supportsLocalModule } = await import('../src/emit/typescript-local.ts');
  const { analyzeComponent } = await import('../src/middle.ts');
  const {
    authoredContextCommitSource,
    authoredContextNoteSource,
    authoredContextSource,
    authoredContextTaskSource,
    authoredSource,
  } = await import('./fixtures/authoring-source.mjs');
  const { typecheckNativeModule } = await import('./fixtures/typecheck-native.mjs');

  const emitters = [
    ['vue3', emitVue3],
    ['vue2', emitVue2],
  ];

  await t.test(
    'all authored static keyed-leaf fixtures emit natively and typecheck strictly',
    () => {
      const cases = [
        {
          name: 'LevelOwner',
          produced: authoredContextSource(),
          key: 'stable',
        },
        {
          name: 'SpanOwner',
          produced: authoredContextCommitSource(),
          key: 'reader',
        },
        {
          name: 'NoteOwner',
          produced: authoredContextNoteSource(),
          key: 'reader',
        },
        {
          name: 'LevelTaskOwner',
          produced: authoredContextTaskSource(),
          key: 'stable',
          bindings: { 'fixture.context-turn': { module: './context-turn', export: 'waitTurn' } },
          declarations: {
            'context-turn':
              'export declare function waitTurn(before: string, signal: AbortSignal): Promise<string>;\n',
          },
        },
        {
          name: 'AsyncTabsOwner',
          produced: authoredSource(
            'context-owned-async-tabs.proto.ts.txt',
            'AsyncTabsOwner',
            'default'
          ),
          key: 'panel',
          bindings: { 'authoring.load-tab': { module: './tabs-loader', export: 'loadTab' } },
          declarations: {
            'tabs-loader':
              'export declare function loadTab(id: string, signal: AbortSignal): Promise<{ kind: "ok"; value: string } | { kind: "err"; error: { kind: "unavailable"; message: string } }>;\n',
          },
        },
      ];

      for (const item of cases) {
        assert.equal(item.produced.status, 'produced', JSON.stringify(item.produced.diagnostics));
        for (const [target, emit] of emitters) {
          assert.equal(
            supportsLocalModule(analyzeComponent(item.produced.component, target), true),
            true,
            `${item.name} must be natively admitted on ${target}`
          );
          const code = emit(
            item.produced.component,
            item.bindings ? { bindings: item.bindings } : {}
          );
          assert.equal(vueTrap.calls, 1, `${item.name} (${target}) reached legacy emitVueModule`);
          assert.doesNotMatch(code, /^  [^ ]/m, `${item.name} (${target}) used legacy indentation`);
          const expectedKey = target === 'vue2' ? `:${item.key}` : item.key;
          assert.ok(
            code.includes(`{ key: ${JSON.stringify(expectedKey)} }`),
            `${item.name} (${target}) missing expected keyed child key ${expectedKey}`
          );
          typecheckNativeModule(code, target, item.declarations ?? {});
        }
      }
    }
  );

  await t.test(
    'Vue 2 prefixes hostile static keys and a prefix-stripped mutant breaks lookup',
    (t) => {
      const ir = hostileStaticKeyedIR();
      for (const [target, emit] of emitters) {
        assert.equal(supportsLocalModule(analyzeComponent(ir, target), true), true);
        const code = emit(ir);
        assert.equal(vueTrap.calls, 1);
        typecheckNativeModule(code, target);
      }

      // Vue 2 fixes `inBrowser` when first loaded and installs a no-op patch without a window,
      // which would leave every later mount in this file without `$el` or `$refs`.
      installDom(t);
      const Vue2 = require('vue2');
      const code = emitVue2(ir);
      const renderKeys = (sourceCode) => {
        const { HostileStaticOwner } = loadModule(sourceCode, { vue: Vue2 });
        const vm = new HostileStaticOwner();
        try {
          const vnode = vm.$options.render.call(vm, vm.$createElement);
          assert.ok(Array.isArray(vnode.children));
          return vnode.children.map((child) => child.key);
        } finally {
          vm.$destroy();
        }
      };

      const emittedKeys = renderKeys(code);
      assert.deepEqual(
        emittedKeys,
        HOSTILE_KEYS.map((key) => `:${key}`)
      );
      const lookup = {};
      emittedKeys.forEach((key, index) => {
        lookup[key] = index;
      });
      assert.equal(Object.keys(lookup).length, HOSTILE_KEYS.length);
      assert.deepEqual(
        emittedKeys.map((key) => lookup[key]),
        HOSTILE_KEYS.map((_, index) => index)
      );

      // Generated-output negative control: removing Vue 2's `:` prefix exposes __proto__ / Object.prototype collisions.
      const mutated = code.replace(/\{ key: ":((?:[^"\\]|\\.)*)" \}/g, '{ key: "$1" }');
      assert.notEqual(mutated, code);
      const brokenKeys = renderKeys(mutated);
      const brokenLookup = {};
      brokenKeys.forEach((key, index) => {
        brokenLookup[key] = index;
      });
      assert.notEqual(
        Object.keys(brokenLookup).length,
        HOSTILE_KEYS.length,
        'negative control must fail plain-object lookup when the Vue 2 prefix is stripped'
      );
    }
  );

  await t.test(
    'composed owner preserves fixed-instance inputs, model/signals, atomic Context, and keyed child lifetime',
    async (t) => {
      const window = installDom(t);
      const ir = controlledContextOwnerIR();
      const bindings = { 'fixture.wait-work': { module: './wait-work', export: 'waitWork' } };
      const declarations = {
        'wait-work': 'export declare function waitWork(signal: AbortSignal): Promise<string>;\n',
      };

      for (const [target, emit] of emitters) {
        assert.equal(supportsLocalModule(analyzeComponent(ir, target), true), true);
        const code = emit(ir, { bindings });
        assert.equal(vueTrap.calls, 1);
        typecheckNativeModule(code, target, declarations);

        const Vue = require(target === 'vue2' ? 'vue2' : 'vue');
        const signals = [];
        const loaded = loadModule(code, {
          vue: Vue,
          './wait-work': {
            waitWork: (signal) =>
              new Promise(() => {
                signals.push(signal);
              }),
          },
        });
        const { ControlledContextOwner, KeyedContextLeaf } = loaded;
        const { HostValueError } = await import('@proto.ui/compiler/support/values');
        const host = window.document.createElement('main');
        window.document.body.append(host);

        if (target === 'vue3') {
          const valueRef = Vue.ref('one');
          const ownerRef = Vue.ref(null);
          const leaves = [];
          const events = [];
          const errors = [];
          const app = Vue.createApp({
            render: () =>
              Vue.h(ControlledContextOwner, {
                ref: ownerRef,
                value: valueRef.value,
                onValueChange: (v) => events.push(['valueChange', v]),
                'onUpdate:value': (v) => events.push(['update:value', v]),
              }),
          });
          app.config.errorHandler = (error) => errors.push(error);
          app.config.warnHandler = () => {};
          app.mixin({
            created() {
              const instance = Vue.getCurrentInstance();
              if (instance?.type === KeyedContextLeaf) leaves.push(instance.exposed);
            },
          });
          app.mount(host);
          let mounted = true;
          const unmount = () => {
            if (!mounted) return;
            mounted = false;
            app.unmount();
            host.remove();
          };
          t.after(unmount);

          assert.equal(leaves.length, 1);
          const ownerHandle = ownerRef.value;
          const leafHandle = leaves[0];
          const beforeSpan = host.querySelector('span');
          assert.ok(beforeSpan);
          assert.equal(ownerHandle.current, 'one');
          assert.equal(leafHandle.initial, 'a:a');
          assert.equal(leafHandle.live, 'a:a');

          assert.equal(ownerHandle.request('two').status, 'committed');
          assert.deepEqual(events, [
            ['valueChange', 'two'],
            ['update:value', 'two'],
          ]);
          // Controlled prop stays authoritative until the parent updates it.
          assert.equal(ownerHandle.current, 'one');

          const seen = [];
          Vue.watch(
            () => leafHandle.live,
            (value) => seen.push(value),
            { flush: 'sync' }
          );
          assert.equal(ownerHandle.updateBoth('b').status, 'committed');
          assert.deepEqual(seen, ['b:b']);
          await Vue.nextTick();
          assert.equal(host.querySelector('span'), beforeSpan);
          assert.equal(leafHandle.initial, 'a:a');
          assert.equal(leafHandle.live, 'b:b');
          assert.equal(beforeSpan.textContent, 'a:a|b:b|idle');

          assert.equal(leafHandle.start().status, 'committed');
          await Vue.nextTick();
          assert.equal(signals.length, 1);
          assert.equal(signals[0].aborted, false);
          assert.equal(beforeSpan.textContent, 'a:a|b:b|loading');

          // Fixed-instance controlled prop rejects withdrawal to undefined. Native owners
          // report it once through acceptedInputs' console.error reporter and keep serving
          // the last accepted inputs; the rejection never reaches the Vue errorHandler.
          const reported = [];
          const consoleError = console.error;
          console.error = (error) => reported.push(error);
          try {
            valueRef.value = undefined;
            await Vue.nextTick();
            assert.equal(ownerHandle.current, 'one');
          } finally {
            console.error = consoleError;
          }
          assert.equal(reported.length, 1, `expected one Vue 3 fixed-instance rejection`);
          assert.ok(reported[0] instanceof HostValueError, `${reported[0]}`);
          assert.equal(reported[0].origin, 'ControlledContextOwner.value');
          assert.deepEqual(errors, []);

          // Restore valid prop before unmounting and check keyed child task/owner retirement.
          valueRef.value = 'one';
          await Vue.nextTick();
          unmount();
          assert.equal(signals[0].aborted, true);
          assert.deepEqual(signals[0].reason, { status: 'owner-ended' });
          assert.deepEqual(leafHandle.start(), { status: 'disposed' });
        } else {
          const events = [];
          const errors = [];
          const previousError = Vue.config.errorHandler;
          const previousTip = Vue.config.productionTip;
          const previousDevtools = Vue.config.devtools;
          Vue.config.errorHandler = (error) => errors.push(error);
          Vue.config.productionTip = false;
          Vue.config.devtools = false;
          const vm = new Vue({
            data: () => ({ value: 'one' }),
            render(h) {
              return h(ControlledContextOwner, {
                ref: 'owner',
                model: {
                  value: this.value,
                  callback: (next) => events.push(['model', next]),
                  expression: 'value',
                },
              });
            },
          }).$mount();
          host.append(vm.$el);
          let mounted = true;
          const destroy = () => {
            if (!mounted) return;
            mounted = false;
            vm.$destroy();
            host.remove();
            Vue.config.errorHandler = previousError;
            Vue.config.productionTip = previousTip;
            Vue.config.devtools = previousDevtools;
          };
          t.after(destroy);

          const ownerVm = vm.$refs.owner;
          assert.equal(ownerVm.$children.length, 1);
          const leafVm = ownerVm.$children[0];
          const ownerHandle = ownerVm.handle;
          const leafHandle = leafVm.handle;
          const beforeSpan = host.querySelector('span');
          assert.ok(beforeSpan);
          assert.equal(ownerHandle.current, 'one');
          assert.equal(leafHandle.initial, 'a:a');
          assert.equal(leafHandle.live, 'a:a');

          assert.equal(ownerHandle.request('two').status, 'committed');
          assert.deepEqual(events, [['model', 'two']]);
          assert.equal(ownerHandle.current, 'one');

          const seen = [];
          vm.$watch(
            () => leafHandle.live,
            (value) => seen.push(value),
            { sync: true }
          );
          assert.equal(ownerHandle.updateBoth('b').status, 'committed');
          assert.deepEqual(seen, ['b:b']);
          await Vue.nextTick();
          assert.equal(host.querySelector('span'), beforeSpan);
          assert.equal(leafHandle.initial, 'a:a');
          assert.equal(leafHandle.live, 'b:b');
          assert.equal(beforeSpan.textContent, 'a:a|b:b|idle');

          assert.equal(leafHandle.start().status, 'committed');
          await Vue.nextTick();
          assert.equal(signals.length, 1);
          assert.equal(signals[0].aborted, false);
          assert.equal(beforeSpan.textContent, 'a:a|b:b|loading');

          // Fixed-instance controlled prop rejects withdrawal to undefined. Native owners
          // report it once through acceptedInputs' console.error reporter and keep serving
          // the last accepted inputs; the rejection never reaches the Vue errorHandler.
          const reported = [];
          const consoleError = console.error;
          console.error = (error) => reported.push(error);
          try {
            vm.value = undefined;
            await Vue.nextTick();
            assert.equal(ownerHandle.current, 'one');
          } finally {
            console.error = consoleError;
          }
          assert.equal(reported.length, 1, `expected one Vue 2 fixed-instance rejection`);
          assert.ok(reported[0] instanceof HostValueError, `${reported[0]}`);
          assert.equal(reported[0].origin, 'ControlledContextOwner.value');
          assert.deepEqual(errors, []);

          // Restore valid prop before destroying and check keyed child task/owner retirement.
          vm.value = 'one';
          await Vue.nextTick();
          destroy();
          assert.equal(signals[0].aborted, true);
          assert.deepEqual(signals[0].reason, { status: 'owner-ended' });
          assert.deepEqual(leafHandle.start(), { status: 'disposed' });
        }
      }
    }
  );

  await t.test(
    'composed owner preserves dynamic controlled inputs and keyed child identity on Vue 3 and Vue 2',
    async (t) => {
      const window = installDom(t);
      const ir = dynamicContextOwnerIR();
      for (const [target, emit] of emitters) {
        assert.equal(supportsLocalModule(analyzeComponent(ir, target), true), true);
        const code = emit(ir);
        assert.equal(vueTrap.calls, 1);
        typecheckNativeModule(code, target);

        const Vue = require(target === 'vue2' ? 'vue2' : 'vue');
        const { DynamicContextOwner } = loadModule(code, { vue: Vue });
        const host = window.document.createElement('main');
        window.document.body.append(host);

        if (target === 'vue3') {
          const valueRef = Vue.ref('one');
          const ownerRef = Vue.ref(null);
          const app = Vue.createApp({
            render: () => Vue.h(DynamicContextOwner, { ref: ownerRef, value: valueRef.value }),
          });
          app.mount(host);
          t.after(() => {
            app.unmount();
            host.remove();
          });

          const beforeSpan = host.querySelector('span');
          assert.ok(beforeSpan);
          assert.equal(beforeSpan.textContent, 'one');
          assert.equal(ownerRef.value.current, 'one');

          valueRef.value = 'two';
          await Vue.nextTick();
          await Vue.nextTick();
          assert.equal(host.querySelector('span'), beforeSpan);
          assert.equal(beforeSpan.textContent, 'two');
          assert.equal(ownerRef.value.current, 'two');

          // Dynamic withdrawal retains the last accepted value without throwing.
          valueRef.value = undefined;
          await Vue.nextTick();
          await Vue.nextTick();
          assert.equal(host.querySelector('span'), beforeSpan);
          assert.equal(beforeSpan.textContent, 'two');
          assert.equal(ownerRef.value.current, 'two');
        } else {
          const previousTip = Vue.config.productionTip;
          const previousDevtools = Vue.config.devtools;
          Vue.config.productionTip = false;
          Vue.config.devtools = false;
          const vm = new Vue({
            data: () => ({ value: 'one' }),
            render(h) {
              return h(DynamicContextOwner, { ref: 'owner', props: { value: this.value } });
            },
          }).$mount();
          host.append(vm.$el);
          t.after(() => {
            vm.$destroy();
            host.remove();
            Vue.config.productionTip = previousTip;
            Vue.config.devtools = previousDevtools;
          });

          const ownerHandle = vm.$refs.owner.handle;
          const beforeSpan = host.querySelector('span');
          assert.ok(beforeSpan);
          assert.equal(beforeSpan.textContent, 'one');
          assert.equal(ownerHandle.current, 'one');

          vm.value = 'two';
          await Vue.nextTick();
          await Vue.nextTick();
          assert.equal(host.querySelector('span'), beforeSpan);
          assert.equal(beforeSpan.textContent, 'two');
          assert.equal(ownerHandle.current, 'two');

          // Dynamic withdrawal retains the last accepted value without throwing.
          vm.value = undefined;
          await Vue.nextTick();
          await Vue.nextTick();
          assert.equal(host.querySelector('span'), beforeSpan);
          assert.equal(beforeSpan.textContent, 'two');
          assert.equal(ownerHandle.current, 'two');
        }
      }
    }
  );
});
