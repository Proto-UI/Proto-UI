import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import path from 'node:path';
import test from 'node:test';
import { Window } from 'happy-dom';
import { AUTHORING_DECLARATIONS, createProtoProgram } from '../src/frontend.ts';
import { produceComponentIR } from '../src/producer.ts';
import { ComponentIRDiagnostic } from '../src/targets/validate.ts';
import { WEB_TARGETS } from '../src/ir.ts';
import { emitters } from './fixtures/input-consumer.mjs';
import { emitReact } from '../src/targets/react.ts';
import { emitVue2 } from '../src/targets/vue2.ts';
import { emitVue3 } from '../src/targets/vue3.ts';
import { emitWebComponents } from '../src/targets/web-components.ts';
import { emitGpui } from '../src/targets/gpui.ts';
import { emitFlutter } from '../src/targets/flutter.ts';
import { typecheckNativeModule } from './fixtures/typecheck-native.mjs';
import { loadGenerated } from './fixtures/load-generated.mjs';

const require = createRequire(import.meta.url);
const repoRoot = path.resolve(import.meta.dirname, '../../..');

const window = new Window({ url: 'http://localhost/' });
for (const name of [
  'window',
  'document',
  'customElements',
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
  'navigator',
  'MutationObserver',
  'getComputedStyle',
]) {
  Object.defineProperty(globalThis, name, {
    configurable: true,
    value: name === 'window' ? window : window[name],
  });
}
globalThis.IS_REACT_ACT_ENVIRONMENT = true;
test.after(() => window.happyDOM.close());

const flush = () => new Promise((resolve) => setImmediate(resolve));

function produce(source, publicName) {
  const entry = path.join(import.meta.dirname, `__style_projection_${publicName}.proto.ts`);
  const program = createProtoProgram({
    rootNames: [entry],
    currentDirectory: repoRoot,
    compilerOptions: { paths: { '@proto.ui/core/authoring': [AUTHORING_DECLARATIONS] } },
    sourceOverrides: { [entry]: source },
  });
  const result = produceComponentIR(program, {
    fileName: entry,
    publicName,
    exportName: 'default',
  });
  assert.equal(result.status, 'produced', JSON.stringify(result.diagnostics));
  return result.component;
}

const APPEARANCE_WITH_PROJECTIONS_SOURCE = `
  import { definePrototype } from '@proto.ui/core/authoring';

  export default definePrototype({
    name: 'appearance-badge',
    setup(def) {
      const props = def.props.define({
        appearance: {
          type: 'enum',
          options: ['default', 'ghost', 'elevated'],
          default: 'default',
        },
      });
      const active = def.state.define<boolean>('active', { initialize: () => false });
      def.expose.state('appearance', props.appearance);
      def.expose.state('active', active);
      def.expose.action(
        'toggle',
        def.action('toggle', (run) => {
          run.set(active, !run.get(active));
        })
      );
      return (r) => r.el('div', {}, [r.get(props.appearance)]);
    },
  });
`;

const STYLE_PROJECTION_PROP_WITH_PROJECTIONS_SOURCE = `
  import { definePrototype } from '@proto.ui/core/authoring';

  export default definePrototype({
    name: 'reserved-style-projection',
    setup(def) {
      const props = def.props.define({
        styleProjection: { type: 'string', default: 'plain' },
      });
      def.expose.state('value', props.styleProjection);
      return (r) => r.el('div', {}, [r.get(props.styleProjection)]);
    },
  });
`;

const STYLE_PROJECTION_PROP_WITHOUT_PROJECTIONS_SOURCE = `
  import { definePrototype } from '@proto.ui/core/authoring';

  export default definePrototype({
    name: 'unprojected-style-projection',
    setup(def) {
      const props = def.props.define({
        styleProjection: { type: 'string', default: 'plain' },
      });
      return (r) => r.el('div', {}, [r.get(props.styleProjection)]);
    },
  });
`;

const WEB_EMITTERS = [
  ['react', emitReact],
  ['vue3', emitVue3],
  ['vue2', emitVue2],
  ['web-components', emitWebComponents],
];

let wcSeed = 0;

async function mountCompiled(target, code, exportName, initialProps) {
  const Vue = target === 'vue2' ? require('vue2') : target === 'vue3' ? require('vue') : undefined;
  const exportsObj = loadGenerated(code, Vue ? { vue: Vue } : {});
  const Component = exportsObj[exportName];
  const host = window.document.body.appendChild(window.document.createElement('main'));

  if (target === 'react') {
    const React = require('react');
    const root = require('react-dom/client').createRoot(host);
    const ref = React.createRef();
    let currentProps = { ...initialProps };
    const render = async () => {
      await React.act(async () => {
        root.render(React.createElement(Component, { ref, ...currentProps }));
        await flush();
      });
    };
    await render();
    return {
      handle: () => ref.current,
      color: () => host.querySelector('div')?.style.color ?? '',
      text: () => host.textContent,
      updateProps: async (next) => {
        currentProps = { ...currentProps, ...next };
        await render();
      },
      toggle: async () => {
        await React.act(async () => {
          ref.current.toggle();
          await flush();
        });
      },
      dispose: async () => {
        await React.act(async () => root.unmount());
        host.remove();
      },
    };
  }

  if (target === 'vue3') {
    const ref = Vue.ref();
    const state = Vue.shallowRef({ ...initialProps });
    const app = Vue.createApp({
      render: () => Vue.h(Component, { ref, ...state.value }),
    });
    app.mount(host);
    await Vue.nextTick();
    await flush();
    return {
      handle: () => ref.value,
      color: () => host.querySelector('div')?.style.color ?? '',
      text: () => host.textContent,
      updateProps: async (next) => {
        state.value = { ...state.value, ...next };
        await Vue.nextTick();
        await flush();
      },
      toggle: async () => {
        ref.value.toggle();
        await Vue.nextTick();
        await flush();
      },
      dispose: async () => {
        app.unmount();
        host.remove();
      },
    };
  }

  if (target === 'vue2') {
    const vm = new Vue({
      data() {
        return { p: { ...initialProps } };
      },
      render(h) {
        return h(Component, { ref: 'comp', props: this.p });
      },
    }).$mount(host.appendChild(window.document.createElement('div')));
    await Vue.nextTick();
    await flush();
    return {
      handle: () => vm.$refs.comp.handle,
      color: () => vm.$el.style.color ?? '',
      text: () => vm.$el.textContent,
      updateProps: async (next) => {
        vm.p = { ...vm.p, ...next };
        await Vue.nextTick();
        await flush();
      },
      toggle: async () => {
        vm.$refs.comp.handle.toggle();
        await Vue.nextTick();
        await flush();
      },
      dispose: async () => {
        vm.$destroy();
        host.remove();
      },
    };
  }

  const tag = `pui-style-proj-appearance-${wcSeed++}`;
  window.customElements.define(tag, Component);
  const el = window.document.createElement(tag);
  for (const [k, v] of Object.entries(initialProps)) el[k] = v;
  host.append(el);
  await flush();
  return {
    handle: () => el,
    color: () =>
      el.shadowRoot?.querySelector('div')?.style.color ??
      el.querySelector('div')?.style.color ??
      '',
    text: () => (el.shadowRoot ?? el).textContent,
    updateProps: async (next) => {
      for (const [k, v] of Object.entries(next)) el[k] = v;
      await flush();
    },
    toggle: async () => {
      el.toggle();
      await flush();
    },
    dispose: async () => {
      host.remove();
      await flush();
    },
  };
}

test('authored appearance prop with expose.state projections lowers, typechecks, and executes across all Web targets plus GPUI/Flutter', async () => {
  const ir = produce(APPEARANCE_WITH_PROJECTIONS_SOURCE, 'AppearanceBadge');

  const gpui = emitGpui(ir);
  assert.match(gpui, /\bstyle_projection:/);
  assert.match(gpui, /\bpub fn with_style_projection\b/);
  assert.match(gpui, /\bpub appearance:/);
  assert.doesNotMatch(gpui, /\bwith_appearance\b/);
  assert.doesNotMatch(gpui, /\bset_appearance\b/);

  const flutter = emitFlutter(ir);
  assert.match(flutter, /\bappearance\b/);

  for (const [target, emit] of WEB_EMITTERS) {
    const code = emit(ir);
    assert.match(code, /\bstyleProjection\b/, `${target} must synthesize styleProjection callback`);
    assert.match(code, /\bappearance\b/, `${target} must preserve authored appearance prop`);

    typecheckNativeModule(code, target);

    const seen = [];
    const instance = await mountCompiled(target, code, 'AppearanceBadge', {
      appearance: 'ghost',
      styleProjection: (proj) => {
        assert.ok(
          Object.isFrozen(proj),
          `${target} projection passed to styleProjection must be frozen`
        );
        seen.push({ appearance: proj.appearance, active: proj.active });
        return {
          color: proj.active ? 'purple' : proj.appearance === 'elevated' ? 'green' : 'blue',
        };
      },
    });
    try {
      assert.equal(instance.handle().appearance, 'ghost', `${target} initial appearance`);
      assert.equal(instance.handle().active, false, `${target} initial active`);
      assert.equal(instance.text(), 'ghost', `${target} initial text`);
      assert.equal(instance.color(), 'blue', `${target} initial styleProjection color`);
      assert.deepEqual(seen.at(-1), { appearance: 'ghost', active: false });

      await instance.updateProps({ appearance: 'elevated' });
      assert.equal(instance.handle().appearance, 'elevated', `${target} updated appearance`);
      assert.equal(instance.text(), 'elevated', `${target} updated text`);
      assert.equal(instance.color(), 'green', `${target} updated styleProjection color`);
      assert.deepEqual(seen.at(-1), { appearance: 'elevated', active: false });

      await instance.toggle();
      assert.equal(instance.handle().active, true, `${target} toggled active`);
      assert.equal(instance.color(), 'purple', `${target} toggled styleProjection color`);
      assert.deepEqual(seen.at(-1), { appearance: 'elevated', active: true });
    } finally {
      await instance.dispose();
    }
  }
});

test('styleProjection prop is reserved only when projections are present across React, Vue 3, Vue 2, and Web Components', () => {
  const projected = produce(
    STYLE_PROJECTION_PROP_WITH_PROJECTIONS_SOURCE,
    'ReservedStyleProjection'
  );
  const unprojected = produce(
    STYLE_PROJECTION_PROP_WITHOUT_PROJECTIONS_SOURCE,
    'UnprojectedStyleProjection'
  );

  for (const [target, emit] of WEB_EMITTERS) {
    assert.throws(
      () => emit(projected),
      (error) =>
        error instanceof ComponentIRDiagnostic &&
        error.code === 'host-name' &&
        error.message.includes('styleProjection'),
      `${target} must reject authored styleProjection prop when projections are present`
    );

    const code = emit(unprojected);
    typecheckNativeModule(code, target);
  }
});

test('surfaceStyle remains an authored prop except in the explicit native attribute-mode carrier', () => {
  const ir = produce(
    STYLE_PROJECTION_PROP_WITHOUT_PROJECTIONS_SOURCE.replaceAll('styleProjection', 'surfaceStyle'),
    'AuthoredSurfaceStyle'
  );
  assert.doesNotThrow(() => emitWebComponents(ir));
  const binding = ir.props.find((prop) => prop.name === 'surfaceStyle');
  assert.ok(binding);
  // This is an authored-name collision, not an unimplemented native feature.
  assert.throws(
    () => emitWebComponents(ir, { styleTokens: 'attribute' }),
    (error) =>
      error instanceof ComponentIRDiagnostic &&
      error.code === 'host-name' &&
      error.category === 'backend-missing' &&
      error.bindings.includes(binding.id)
  );
  for (const target of WEB_TARGETS.filter((target) => target !== 'web-components'))
    assert.doesNotThrow(() => emitters[target](ir, { styleTokens: 'attribute' }));
});
