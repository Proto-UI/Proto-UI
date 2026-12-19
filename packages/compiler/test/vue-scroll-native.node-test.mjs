// Native Vue 3 and Vue 2 lowering for standalone root `scroll` capabilities.
// Verifies realization-driven admission, no-legacy traps, strict framework typechecking,
// fail-closed boundaries, and Vue 3 / Vue 2 runtime execution including view commits,
// anchor preservation, KeepAlive epochs, Context updates, and teardown.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { Window } from 'happy-dom';
import ts from 'typescript';
import { numberBits } from '../src/ir.ts';
import { createProtoProgram } from '../src/frontend.ts';
import { produceComponentIR } from '../src/producer.ts';
import { analyzeComponent } from '../src/middle.ts';
import { CodeWriter } from '../src/emit/code-writer.ts';
import { lowerLocalModule, supportsLocalModule } from '../src/emit/typescript-local.ts';
import { reactLocalBinding } from '../src/hosts/react.ts';
import { webComponentsLocalBinding } from '../src/hosts/web-components.ts';
import { emitVue2 } from '../src/targets/vue2.ts';
import { emitVue3 } from '../src/targets/vue3.ts';
import { authoredSource } from './fixtures/authoring-source.mjs';
import { typecheckNativeModule } from './fixtures/typecheck-native.mjs';

const require = createRequire(import.meta.url);
const presentationFixture = new URL(
  './fixtures/authoring-presentation/presentation.proto.ts.txt',
  import.meta.url
);
const entry = fileURLToPath(presentationFixture);
const project = fileURLToPath(
  new URL('./fixtures/authoring-presentation/tsconfig.json', import.meta.url)
);

function produce(source, publicName, exportName = 'default') {
  const program = createProtoProgram({
    rootNames: [entry],
    project,
    sourceOverrides: { [entry]: source },
  });
  const result = produceComponentIR(program, { fileName: entry, publicName, exportName });
  assert.equal(result.status, 'produced', JSON.stringify(result.diagnostics));
  return result.component;
}

function authoredPresentation(name) {
  const result = authoredSource(presentationFixture, name, name);
  assert.equal(result.status, 'produced', JSON.stringify(result.diagnostics));
  return result.component;
}

const verticalProbeSource = `import {
  definePrototype,
  tw,
  type ScrollSample,
} from '@proto.ui/core/authoring';

export default definePrototype({
  name: 'scroll-probe',
  setup(def) {
    const props = def.props.define({
      position: { type: 'number', default: 0 },
    });
    const lastRevision = def.state.define<number>('lastRevision', { initialize: () => -1 });
    const lastPosition = def.state.define<number>('lastPosition', { initialize: () => -1 });
    const sampled = def.expose.event<ScrollSample>('sampled');
    def.view.scroll({
      mode: 'vertical',
      preserveAnchor: true,
      position: props.position,
      onSample: def.action<[ScrollSample], void>('record', (run, sample) => {
        run.set(lastRevision, sample.revision);
        run.set(lastPosition, sample.position);
        run.emit(sampled, sample);
      }),
    });
    def.expose.state('lastRevision', lastRevision);
    def.expose.state('lastPosition', lastPosition);
    return (view) => view.el('section', { style: tw('scroll-root') }, [view.slot()]);
  },
});
`;

const horizontalStateSource = `import {
  definePrototype,
  type ScrollSample,
} from '@proto.ui/core/authoring';

export default definePrototype({
  name: 'horizontal-scroll',
  setup(def) {
    const pos = def.state.define<number>('pos', { initialize: () => 0 });
    const sampled = def.expose.event<ScrollSample>('sampled');
    def.view.scroll({
      mode: 'horizontal',
      position: pos,
      onSample: def.action<[ScrollSample], void>('record', (run, sample) => {
        run.emit(sampled, sample);
      }),
    });
    def.expose.action(
      'jump',
      def.action<[number], void>('jump', (run, next) => {
        run.set(pos, next);
      })
    );
    return (view) => view.el('section', {}, [view.slot()]);
  },
});
`;

const contextScrollSource = `import {
  createContextKey,
  definePrototype,
  type ScrollSample,
} from '@proto.ui/core/authoring';

export const SCROLL_POS = createContextKey<number>('scroll-pos');

export default definePrototype({
  name: 'context-scroll',
  setup(def) {
    const pos = def.context.consume(SCROLL_POS);
    const sampled = def.expose.event<ScrollSample>('sampled');
    def.view.scroll({
      mode: 'vertical',
      position: pos,
      onSample: def.action<[ScrollSample], void>('record', (run, sample) => {
        run.emit(sampled, sample);
      }),
    });
    return (view) => view.el('section', {}, [view.slot()]);
  },
});
`;

const bareScrollSource = `import { definePrototype } from '@proto.ui/core/authoring';

export default definePrototype({
  name: 'bare-scroll',
  setup(def) {
    def.view.scroll({ mode: 'vertical' });
    return (view) => view.el('section', {}, [view.slot()]);
  },
});
`;

const controlledScrollSource = `import {
  definePrototype,
  type ScrollSample,
} from '@proto.ui/core/authoring';

export default definePrototype({
  name: 'controlled-scroll',
  setup(def) {
    const props = def.props.define({
      position: { type: 'number', optional: true, controlMode: 'dynamic' },
    });
    const pos = def.state.define<number>('pos', { initialize: () => 0 });
    const positionChange = def.expose.event<number>('positionChange');
    const sampled = def.expose.event<ScrollSample>('sampled');
    def.expose.controlled(props.position, positionChange, pos);
    def.view.scroll({
      mode: 'vertical',
      position: pos,
      onSample: def.action<[ScrollSample], void>('record', (run, sample) => {
        run.emit(sampled, sample);
      }),
    });
    def.expose.state('pos', pos);
    return (view) => view.el('section', {}, [view.slot()]);
  },
});
`;

const multiCapScrollSource = `import { asAccessible, definePrototype } from '@proto.ui/core/authoring';

export default definePrototype({
  name: 'multi-cap-scroll',
  setup(def) {
    const a11y = asAccessible();
    a11y.role('region');
    def.view.scroll({ mode: 'vertical', preserveAnchor: true });
    return (view) => view.el('section', {}, [view.slot()]);
  },
});
`;

const composedScrollSource = `import { definePrototype } from '@proto.ui/core/authoring';

const Leaf = definePrototype({
  name: 'scroll-leaf',
  setup() {
    return (view) => view.el('span', {}, ['Leaf']);
  },
});

export default definePrototype({
  name: 'composed-scroll',
  setup(def) {
    def.view.scroll({ mode: 'vertical', preserveAnchor: true });
    return (view) => view.el('section', {}, [view.child(Leaf, { key: 'leaf', props: {} })]);
  },
});
`;

function withNullaryCallback(base) {
  const ir = structuredClone(base);
  const src = ir.source;
  const zero = { kind: 'lit', value: { kind: 'number', bits: numberBits(0) } };
  const one = { kind: 'lit', value: { kind: 'number', bits: numberBits(1) } };
  ir.id = 'nullary-scroll';
  ir.name = 'NullaryScroll';
  ir.fields = [
    ...ir.fields,
    {
      kind: 'state',
      binding: { id: 'hits', name: 'hits', type: 'number', source: src },
      init: 'init_hits',
    },
  ];
  ir.projections = [...ir.projections, { name: 'hits', fn: 'read_hits' }];
  ir.behaviors = [
    ...ir.behaviors,
    {
      binding: { id: 'init_hits', name: 'init_hits', type: 'number', source: src },
      phase: 'init',
      params: [],
      dependencies: [],
      body: [{ kind: 'return', value: zero, source: src }],
    },
    {
      binding: { id: 'read_hits', name: 'read_hits', type: 'number', source: src },
      phase: 'pure',
      params: [],
      dependencies: ['hits'],
      body: [{ kind: 'return', value: { kind: 'state', id: 'hits' }, source: src }],
    },
    {
      binding: { id: 'act_ping', name: 'ping', type: 'unit', source: src },
      phase: 'action',
      params: [],
      dependencies: ['hits'],
      body: [
        {
          kind: 'set',
          target: 'hits',
          value: { kind: 'bin', op: 'add', left: { kind: 'state', id: 'hits' }, right: one },
          source: src,
        },
        { kind: 'return', source: src },
      ],
    },
  ];
  ir.capabilities = ir.capabilities.map((cap) =>
    cap.kind === 'scroll' ? { ...cap, callback: 'act_ping' } : cap
  );
  return ir;
}

function withRealization(unit, patch) {
  const next = patch(unit.description.realizations.scroll);
  const bodies = new Map(unit.bodies);
  const body = unit.bodies.get(unit.ir.id);
  const realizations = new Map(body.realizations);
  if (next.role === 'unsupported') realizations.delete('scroll');
  else realizations.set('scroll', next);
  bodies.set(unit.ir.id, { ...body, realizations });
  return {
    ...unit,
    bodies,
    description: {
      ...unit.description,
      realizations: { ...unit.description.realizations, scroll: next },
    },
  };
}

function loadModule(sourceText, Vue) {
  const { outputText } = ts.transpileModule(sourceText, {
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

function installDom(t) {
  const win = new Window({ url: 'http://localhost/' });
  const rawCreateElement = win.document.createElement.bind(win.document);
  win.document.createElement = (tagName, options) => {
    const el = rawCreateElement(tagName, options);
    if (String(tagName).toLowerCase() === 'section') {
      let top = 0;
      let left = 0;
      Object.defineProperties(el, {
        scrollTop: {
          configurable: true,
          get: () => top,
          set: (value) => {
            top = Number(value) || 0;
          },
        },
        scrollLeft: {
          configurable: true,
          get: () => left,
          set: (value) => {
            left = Number(value) || 0;
          },
        },
        clientHeight: { configurable: true, get: () => 60 },
        scrollHeight: {
          configurable: true,
          get: () => Math.max(60, el.children.length * 24),
        },
        clientWidth: { configurable: true, get: () => 160 },
        scrollWidth: {
          configurable: true,
          get: () => Math.max(160, el.children.length * 32),
        },
        getClientRects: {
          configurable: true,
          value: () => (el.style.display === 'none' ? [] : [{ width: 160, height: 60 }]),
        },
        getBoundingClientRect: {
          configurable: true,
          value: () => ({
            x: 0,
            y: 0,
            top: 0,
            left: 0,
            right: 160,
            bottom: 60,
            width: 160,
            height: 60,
          }),
        },
      });
    }
    return el;
  };
  const globals = [
    ['window', win],
    ['document', win.document],
    ['Node', win.Node],
    ['Element', win.Element],
    ['HTMLElement', win.HTMLElement],
    ['SVGElement', win.SVGElement],
    ['Event', win.Event],
    ['CustomEvent', win.CustomEvent],
    ['MutationObserver', win.MutationObserver],
    ['navigator', win.navigator],
    [
      'ResizeObserver',
      class {
        observe() {}
        unobserve() {}
        disconnect() {}
      },
    ],
  ];
  const descriptors = new Map(
    globals.map(([name]) => [name, Object.getOwnPropertyDescriptor(globalThis, name)])
  );
  for (const [name, value] of globals) {
    Object.defineProperty(globalThis, name, {
      configurable: true,
      writable: true,
      value,
    });
  }
  t.after(async () => {
    await win.happyDOM.close();
    for (const [name, descriptor] of descriptors) {
      if (descriptor) Object.defineProperty(globalThis, name, descriptor);
      else delete globalThis[name];
    }
  });
  return win;
}

test('standalone root scroll lowers natively on Vue 3 and Vue 2 without legacy fallback', (t) => {
  for (const method of ['line', 'raw', 'capture', 'toString']) {
    t.mock.method(CodeWriter.prototype, method, () => {
      throw new Error('Unexpected legacy CodeWriter emission for native Vue scroll');
    });
  }

  const anchored = authoredPresentation('Anchored');
  const verticalProbe = produce(verticalProbeSource, 'ScrollProbe');
  const horizontalProbe = produce(horizontalStateSource, 'HorizontalScroll');
  const contextProbe = produce(contextScrollSource, 'ContextScroll');
  const bareProbe = produce(bareScrollSource, 'BareScroll');
  const controlledProbe = produce(controlledScrollSource, 'ControlledScroll');
  const nullaryProbe = withNullaryCallback(bareProbe);
  const programs = [
    anchored,
    verticalProbe,
    horizontalProbe,
    contextProbe,
    bareProbe,
    controlledProbe,
  ];

  for (const [target, emit] of [
    ['vue3', emitVue3],
    ['vue2', emitVue2],
  ]) {
    const emitted = [];
    for (const ir of programs) {
      const unit = analyzeComponent(ir, target);
      assert.equal(
        supportsLocalModule(unit),
        false,
        `${target} ${ir.name} requires explicit opt-in`
      );
      assert.equal(
        supportsLocalModule(unit, { capabilities: ['scroll'] }),
        true,
        `${target} ${ir.name} admitted`
      );
      const code = emit(ir);
      assert.doesNotMatch(code, /^  [^ ]/m, `${target} ${ir.name} uses legacy indentation`);
      assert.doesNotMatch(
        code,
        /\bbindInputView\b/,
        `${target} ${ir.name} uses legacy bindInputView`
      );
      assert.match(
        code,
        /import \{ ViewGeometry \} from "@proto\.ui\/compiler\/support\/view-geometry";/,
        `${target} ${ir.name}`
      );
      assert.match(
        code,
        /import \{ bindScroll \} from "@proto\.ui\/compiler\/support\/viewport";/,
        `${target} ${ir.name}`
      );
      assert.match(code, /\bbindViewEpoch\(/, `${target} ${ir.name}`);
      assert.match(
        code,
        /\$geometry\.attach\(_root, \$signal, undefined\);/,
        `${target} ${ir.name}`
      );
      assert.match(code, /\$geometry\.commit\(\$revision\);/, `${target} ${ir.name}`);
      if (target === 'vue3') {
        assert.match(code, /\bonMounted\(/, ir.name);
        assert.match(code, /\bonUpdated\(/, ir.name);
        assert.match(code, /\bonActivated\(/, ir.name);
        assert.match(code, /\bonDeactivated\(/, ir.name);
        assert.match(code, /\bonBeforeUnmount\(/, ir.name);
      } else {
        assert.match(code, /\bmounted\(\)/, ir.name);
        assert.match(code, /\bupdated\(\)/, ir.name);
        assert.match(code, /\bactivated\(\)/, ir.name);
        assert.match(code, /\bdeactivated\(\)/, ir.name);
        assert.match(code, /\bbeforeDestroy\(\)/, ir.name);
      }
      emitted.push(code);
    }
    typecheckNativeModule(emitted, target);
  }
});

test('scroll admission follows TargetDescription realizations and fails closed', () => {
  const options = { capabilities: ['scroll'] };
  const verticalProbe = produce(verticalProbeSource, 'ScrollProbe');
  const multiCap = produce(multiCapScrollSource, 'MultiCapScroll');
  const nullaryProbe = withNullaryCallback(produce(bareScrollSource, 'NullaryScroll'));
  const rows = authoredPresentation('Rows');
  const presentation = produce(composedScrollSource, 'ComposedScroll');

  for (const target of ['vue3', 'vue2']) {
    const unit = analyzeComponent(verticalProbe, target);
    assert.equal(supportsLocalModule(unit), false);
    assert.equal(supportsLocalModule(unit, { capabilities: ['overlay'] }), false);
    assert.equal(supportsLocalModule(unit, options), true);

    for (const [label, patch] of [
      ['unsupported role', () => ({ role: 'unsupported', reason: 'disabled' })],
      ['incompatible root', (cur) => ({ ...cur, roots: ['slot'] })],
      ['narrowed mode', (cur) => ({ ...cur, modes: ['horizontal'] })],
      ['narrowed inputs', (cur) => ({ ...cur, inputs: ['preserveAnchor'] })],
      ['callback none', (cur) => ({ ...cur, callback: 'none' })],
      ['callback nullary', (cur) => ({ ...cur, callback: 'nullary' })],
    ]) {
      assert.equal(
        supportsLocalModule(withRealization(unit, patch), options),
        false,
        `${target}: ${label}`
      );
    }

    assert.equal(
      supportsLocalModule(analyzeComponent(multiCap, target), options),
      false,
      `${target} rejects extra capabilities`
    );
    assert.equal(
      supportsLocalModule(analyzeComponent(rows, target), options),
      false,
      `${target} keeps scroll+window on legacy`
    );
    assert.equal(
      supportsLocalModule(analyzeComponent(presentation, target), options),
      false,
      `${target} keeps composed presentation on legacy`
    );
    assert.equal(
      supportsLocalModule(analyzeComponent(nullaryProbe, target), options),
      true,
      `${target} admits a zero-argument scroll callback`
    );
  }

  // A host without the current geometry-effects hook fails closed at lowering time.
  const withoutGeometryEffects = (ctx) => ({
    ...webComponentsLocalBinding(ctx),
    geometryEffects: undefined,
  });
  const wcUnit = analyzeComponent(verticalProbe, 'web-components');
  assert.equal(supportsLocalModule(wcUnit), false, 'web-components default admission unchanged');
  assert.throws(
    () => lowerLocalModule(wcUnit, withoutGeometryEffects, options),
    (error) => error?.name === 'ComponentIRDiagnostic' && error?.code === 'host-lowering',
    'a host without geometryEffects fails closed'
  );
  assert.ok(
    lowerLocalModule(wcUnit, webComponentsLocalBinding, options),
    'Web Components provides the current geometry-effects hook'
  );
  assert.ok(
    lowerLocalModule(analyzeComponent(verticalProbe, 'react'), reactLocalBinding, options),
    'React provides the current geometry-effects hook'
  );

  // Direct IR with a mismatched callback payload stays out of native admission.
  const badPayload = withNullaryCallback(produce(bareScrollSource, 'BadPayloadScroll'));
  const ping = badPayload.behaviors.find((fn) => fn.binding.id === 'act_ping');
  ping.params = [{ id: 'bad', name: 'bad', type: 'text', source: badPayload.source }];
  assert.equal(
    supportsLocalModule(analyzeComponent(badPayload, 'vue3'), options),
    false,
    'non-ScrollSample payload rejected'
  );
});

test('native Vue 3 and Vue 2 scroll components execute prop, anchor, state KeepAlive, Context, and teardown traces', async (t) => {
  const win = installDom(t);
  const anchoredIr = authoredPresentation('Anchored');
  const verticalIr = produce(verticalProbeSource, 'ScrollProbe');
  const horizontalIr = produce(horizontalStateSource, 'HorizontalScroll');
  const contextIr = produce(contextScrollSource, 'ContextScroll');
  const controlledIr = produce(controlledScrollSource, 'ControlledScroll');

  for (const [target, emit] of [
    ['vue3', emitVue3],
    ['vue2', emitVue2],
  ]) {
    await t.test(target, async (t) => {
      const Vue = require(target === 'vue2' ? 'vue2' : 'vue');
      if (target === 'vue2') {
        const previous = {
          devtools: Vue.config.devtools,
          productionTip: Vue.config.productionTip,
        };
        Vue.config.devtools = Vue.config.productionTip = false;
        t.after(() => Object.assign(Vue.config, previous));
      }

      // Case A: vertical position prop, user scroll event, handle projection, and teardown.
      await t.test('prop updates, user scroll, and teardown', async (t) => {
        const { ScrollProbe } = loadModule(emit(verticalIr), Vue);
        const host = win.document.createElement('main');
        win.document.body.append(host);
        t.after(() => host.remove());
        const events = [];
        let handle;
        let setPosition;
        let unmount;
        if (target === 'vue3') {
          const pos = Vue.ref(0);
          const ref = Vue.shallowRef();
          const app = Vue.createApp({
            render: () =>
              Vue.h(
                ScrollProbe,
                { ref, position: pos.value, onSampled: (s) => events.push(s) },
                () =>
                  Array.from({ length: 10 }, (_, i) => Vue.h('div', { key: String(i) }, String(i)))
              ),
          });
          app.mount(host);
          handle = ref.value;
          setPosition = (next) => {
            pos.value = next;
            return Vue.nextTick();
          };
          unmount = () => app.unmount();
        } else {
          const vm = new Vue({
            data: () => ({ position: 0 }),
            render(h) {
              return h(
                ScrollProbe,
                {
                  ref: 'probe',
                  props: { position: this.position },
                  on: { sampled: (s) => events.push(s) },
                },
                Array.from({ length: 10 }, (_, i) => h('div', { key: String(i) }, String(i)))
              );
            },
          }).$mount(host.appendChild(win.document.createElement('div')));
          handle = vm.$refs.probe.handle;
          setPosition = (next) => {
            vm.position = next;
            return Vue.nextTick();
          };
          unmount = () => {
            vm.$destroy();
            vm.$el.remove();
          };
        }

        const root = host.querySelector('section');
        assert.equal(root.style.getPropertyValue('overflow-y'), 'auto');
        assert.equal(root.style.getPropertyValue('overflow-anchor'), 'none');
        assert.equal(events.length, 1);
        assert.deepEqual(events[0], {
          generation: 1,
          revision: 0,
          position: 0,
          viewportRatio: 0.25,
          atStart: true,
          atEnd: false,
        });
        assert.equal(handle.lastRevision, 0);
        assert.equal(handle.lastPosition, 0);

        await setPosition(0.5);
        assert.equal(root.scrollTop, 90);
        assert.deepEqual(events.at(-1), {
          generation: 1,
          revision: 1,
          position: 0.5,
          viewportRatio: 0.25,
          atStart: false,
          atEnd: false,
        });
        assert.equal(handle.lastRevision, 1);
        assert.equal(handle.lastPosition, 0.5);

        root.scrollTop = 180;
        root.dispatchEvent(new win.Event('scroll'));
        assert.equal(root.scrollTop, 180);
        assert.deepEqual(events.at(-1), {
          generation: 1,
          revision: 1,
          position: 1,
          viewportRatio: 0.25,
          atStart: false,
          atEnd: true,
        });

        const countBeforeUnmount = events.length;
        unmount();
        assert.equal(root.style.getPropertyValue('overflow-y'), '');
        assert.equal(root.style.getPropertyValue('overflow-anchor'), '');
        root.scrollTop = 0;
        root.dispatchEvent(new win.Event('scroll'));
        assert.equal(events.length, countBeforeUnmount);
        assert.throws(
          () => handle.lastRevision,
          (error) => error?.name === 'DisposedInstanceError' && error?.code === 'disposed'
        );
      });

      // Case B: authored Anchored preserves scroll anchor when slot items prepend.
      await t.test('Anchored preserves scroll anchor on slot prepend', async (t) => {
        const { Anchored } = loadModule(emit(anchoredIr), Vue);
        const host = win.document.createElement('main');
        win.document.body.append(host);
        t.after(() => host.remove());
        let prepend;
        let unmount;
        if (target === 'vue3') {
          const items = Vue.ref(Array.from({ length: 10 }, (_, i) => String(i)));
          const app = Vue.createApp({
            render: () =>
              Vue.h(Anchored, null, () => items.value.map((k) => Vue.h('div', { key: k }, k))),
          });
          app.mount(host);
          prepend = () => {
            items.value = ['a', 'b', ...items.value];
            return Vue.nextTick();
          };
          unmount = () => app.unmount();
        } else {
          const vm = new Vue({
            data: () => ({ items: Array.from({ length: 10 }, (_, i) => String(i)) }),
            render(h) {
              return h(
                Anchored,
                this.items.map((k) => h('div', { key: k }, k))
              );
            },
          }).$mount(host.appendChild(win.document.createElement('div')));
          prepend = () => {
            vm.items = ['a', 'b', ...vm.items];
            return Vue.nextTick();
          };
          unmount = () => {
            vm.$destroy();
            vm.$el.remove();
          };
        }
        t.after(unmount);

        const root = host.querySelector('section');
        root.scrollTop = 40;
        await prepend();
        assert.equal(root.scrollTop, 88);
      });

      // Case C: state-only horizontal position + KeepAlive deactivate/reactivate epoch.
      await t.test('state-driven horizontal scroll across KeepAlive epochs', async (t) => {
        const { HorizontalScroll } = loadModule(emit(horizontalIr), Vue);
        const host = win.document.createElement('main');
        win.document.body.append(host);
        t.after(() => host.remove());
        const events = [];
        let handle;
        let setVisible;
        let unmount;
        if (target === 'vue3') {
          const visible = Vue.ref(true);
          const ref = Vue.shallowRef();
          const app = Vue.createApp({
            render: () =>
              Vue.h(Vue.KeepAlive, null, () =>
                visible.value
                  ? Vue.h(HorizontalScroll, { ref, onSampled: (s) => events.push(s) }, () =>
                      Array.from({ length: 10 }, (_, i) =>
                        Vue.h('div', { key: String(i) }, String(i))
                      )
                    )
                  : null
              ),
          });
          app.mount(host);
          handle = ref.value;
          setVisible = (next) => {
            visible.value = next;
            return Vue.nextTick();
          };
          unmount = () => app.unmount();
        } else {
          const vm = new Vue({
            data: () => ({ visible: true }),
            render(h) {
              return h('div', [
                h(
                  'keep-alive',
                  this.visible
                    ? [
                        h(
                          HorizontalScroll,
                          { ref: 'scroll', on: { sampled: (s) => events.push(s) } },
                          Array.from({ length: 10 }, (_, i) =>
                            h('div', { key: String(i) }, String(i))
                          )
                        ),
                      ]
                    : []
                ),
              ]);
            },
          }).$mount(host.appendChild(win.document.createElement('div')));
          handle = vm.$refs.scroll.handle;
          setVisible = (next) => {
            vm.visible = next;
            return Vue.nextTick();
          };
          unmount = () => {
            vm.$destroy();
            vm.$el.remove();
          };
        }
        t.after(unmount);

        const root = host.querySelector('section');
        assert.equal(root.style.getPropertyValue('overflow-x'), 'auto');
        assert.deepEqual(events[0], {
          generation: 1,
          revision: 0,
          position: 0,
          viewportRatio: 0.5,
          atStart: true,
          atEnd: false,
        });

        assert.equal(handle.jump(0.5).status, 'committed');
        await Vue.nextTick();
        assert.equal(root.scrollLeft, 80);
        assert.deepEqual(events.at(-1), {
          generation: 1,
          revision: 1,
          position: 0.5,
          viewportRatio: 0.5,
          atStart: false,
          atEnd: false,
        });

        await setVisible(false);
        assert.equal(root.style.getPropertyValue('overflow-x'), '');
        const countWhileInactive = events.length;
        assert.equal(handle.jump(1).status, 'committed');
        await Vue.nextTick();
        assert.equal(events.length, countWhileInactive);

        await setVisible(true);
        assert.equal(host.querySelector('section'), root);
        assert.equal(root.style.getPropertyValue('overflow-x'), 'auto');
        assert.equal(root.scrollLeft, 160);
        assert.deepEqual(events.at(-1), {
          generation: 2,
          revision: 0,
          position: 1,
          viewportRatio: 0.5,
          atStart: false,
          atEnd: true,
        });
      });

      // Case D: Context-driven scroll position re-renders and commits on provider updates.
      await t.test('Context-driven scroll position updates on provider change', async (t) => {
        const { ContextScroll, SCROLL_POS } = loadModule(emit(contextIr), Vue);
        const host = win.document.createElement('main');
        win.document.body.append(host);
        t.after(() => host.remove());
        const events = [];
        let setContext;
        let unmount;
        if (target === 'vue3') {
          const pos = Vue.ref(0);
          const app = Vue.createApp({
            setup() {
              Vue.provide(SCROLL_POS, () => pos.value);
              return () =>
                Vue.h(ContextScroll, { onSampled: (s) => events.push(s) }, () =>
                  Array.from({ length: 10 }, (_, i) => Vue.h('div', { key: String(i) }, String(i)))
                );
            },
          });
          app.mount(host);
          setContext = (next) => {
            pos.value = next;
            return Vue.nextTick();
          };
          unmount = () => app.unmount();
        } else {
          const vm = new Vue({
            data: () => ({ pos: 0 }),
            provide() {
              return { [SCROLL_POS]: () => this.pos };
            },
            render(h) {
              return h(
                ContextScroll,
                { on: { sampled: (s) => events.push(s) } },
                Array.from({ length: 10 }, (_, i) => h('div', { key: String(i) }, String(i)))
              );
            },
          }).$mount(host.appendChild(win.document.createElement('div')));
          setContext = (next) => {
            vm.pos = next;
            return Vue.nextTick();
          };
          unmount = () => {
            vm.$destroy();
            vm.$el.remove();
          };
        }
        t.after(unmount);

        const root = host.querySelector('section');
        assert.equal(root.scrollTop, 0);
        assert.equal(events.at(-1).revision, 0);
        assert.equal(events.at(-1).position, 0);

        await setContext(0.5);
        assert.equal(root.scrollTop, 90);
        assert.equal(events.at(-1).revision, 1);
        assert.equal(events.at(-1).position, 0.5);
      });

      // Case E: dynamic controlled position updates cell, publishes revision, and commits on update.
      await t.test('dynamic controlled position updates and commits', async (t) => {
        const { ControlledScroll } = loadModule(emit(controlledIr), Vue);
        const host = win.document.createElement('main');
        win.document.body.append(host);
        t.after(() => host.remove());
        const events = [];
        let handle;
        let setControlled;
        let unmount;
        if (target === 'vue3') {
          const pos = Vue.ref(undefined);
          const ref = Vue.shallowRef();
          const app = Vue.createApp({
            render: () =>
              Vue.h(
                ControlledScroll,
                { ref, position: pos.value, onSampled: (s) => events.push(s) },
                () =>
                  Array.from({ length: 10 }, (_, i) => Vue.h('div', { key: String(i) }, String(i)))
              ),
          });
          app.mount(host);
          handle = ref.value;
          setControlled = (next) => {
            pos.value = next;
            return Vue.nextTick();
          };
          unmount = () => app.unmount();
        } else {
          const vm = new Vue({
            data: () => ({ position: undefined }),
            render(h) {
              return h(
                ControlledScroll,
                {
                  ref: 'ctrl',
                  props: { position: this.position },
                  on: { sampled: (s) => events.push(s) },
                },
                Array.from({ length: 10 }, (_, i) => h('div', { key: String(i) }, String(i)))
              );
            },
          }).$mount(host.appendChild(win.document.createElement('div')));
          handle = vm.$refs.ctrl.handle;
          setControlled = (next) => {
            vm.position = next;
            return Vue.nextTick();
          };
          unmount = () => {
            vm.$destroy();
            vm.$el.remove();
          };
        }
        t.after(unmount);

        const root = host.querySelector('section');
        assert.equal(handle.pos, 0);
        assert.equal(root.scrollTop, 0);
        assert.equal(events.at(-1).revision, 0);

        await setControlled(0.5);
        assert.equal(handle.pos, 0.5);
        assert.equal(root.scrollTop, 90);
        assert.equal(events.at(-1).revision, 1);
        assert.equal(events.at(-1).position, 0.5);

        // Withdrawal retains the last accepted controlled position without regressing scrollTop.
        await setControlled(undefined);
        assert.equal(handle.pos, 0.5);
        assert.equal(root.scrollTop, 90);
      });

      // Case F: the generated updated hook is load-bearing for prop commits.
      await t.test(
        'negative control: dropping the updated geometry commit stalls prop updates',
        async (t) => {
          const generated = emit(verticalIr);
          let replaced = 0;
          const updatedHook = target === 'vue3' ? 'onUpdated\\(\\(\\) => \\{' : 'updated\\(\\) \\{';
          const mutated = generated.replace(
            new RegExp(`(${updatedHook}[\\s\\S]*?)\\$geometry\\.commit\\(\\$revision\\);`),
            (_match, prefix) => {
              replaced += 1;
              return `${prefix}/* dropped updated geometry commit */`;
            }
          );
          assert.equal(replaced, 1, `${target} should emit one updated geometry commit`);

          const { ScrollProbe } = loadModule(mutated, Vue);
          const host = win.document.createElement('main');
          win.document.body.append(host);
          t.after(() => host.remove());
          const events = [];
          let setPosition;
          let unmount;
          if (target === 'vue3') {
            const pos = Vue.ref(0);
            const app = Vue.createApp({
              render: () =>
                Vue.h(ScrollProbe, { position: pos.value, onSampled: (s) => events.push(s) }, () =>
                  Array.from({ length: 10 }, (_, i) => Vue.h('div', { key: String(i) }, String(i)))
                ),
            });
            app.mount(host);
            setPosition = (next) => {
              pos.value = next;
              return Vue.nextTick();
            };
            unmount = () => app.unmount();
          } else {
            const vm = new Vue({
              data: () => ({ position: 0 }),
              render(h) {
                return h(
                  ScrollProbe,
                  { props: { position: this.position }, on: { sampled: (s) => events.push(s) } },
                  Array.from({ length: 10 }, (_, i) => h('div', { key: String(i) }, String(i)))
                );
              },
            }).$mount(host.appendChild(win.document.createElement('div')));
            setPosition = (next) => {
              vm.position = next;
              return Vue.nextTick();
            };
            unmount = () => {
              vm.$destroy();
              vm.$el.remove();
            };
          }
          t.after(unmount);

          const root = host.querySelector('section');
          assert.equal(events.length, 1);
          await setPosition(0.5);
          assert.equal(root.scrollTop, 0);
          assert.equal(events.length, 1);
        }
      );
    });
  }
});
