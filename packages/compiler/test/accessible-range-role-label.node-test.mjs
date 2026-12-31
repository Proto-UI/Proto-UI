import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import path from 'node:path';
import test from 'node:test';
import { Window } from 'happy-dom';
import { createControlLabelRef } from '@proto.ui/compiler/support/control-label';
import { AUTHORING_DECLARATIONS, createProtoProgram } from '../src/frontend.ts';
import { produceComponentIR } from '../src/producer.ts';
import { ComponentIRDiagnostic, validateComponent } from '../src/targets/validate.ts';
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

const WEB_EMITTERS = {
  react: emitReact,
  vue3: emitVue3,
  vue2: emitVue2,
  'web-components': emitWebComponents,
};

const flush = () => new Promise((resolve) => setImmediate(resolve));

function produce(source, publicName, { expectProduced = true } = {}) {
  const entry = path.join(import.meta.dirname, `__a11y_expand_${publicName}.proto.ts`);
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
  if (expectProduced) {
    assert.equal(result.status, 'produced', JSON.stringify(result.diagnostics));
    return result.component;
  }
  return result;
}

let wcSeed = 0;

async function mountCompiled(target, code, exportName, initialProps = {}, children = 'Item') {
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
        root.render(React.createElement(Component, { ref, ...currentProps }, children));
        await flush();
      });
    };
    await render();
    return {
      handle: () => ref.current,
      rootEl: () => host.firstElementChild,
      setProps: async (next) => {
        currentProps = { ...currentProps, ...next };
        await render();
      },
      run: async (fn) => {
        await React.act(async () => {
          await fn();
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
    const state = Vue.reactive({ ...initialProps });
    const app = Vue.createApp({
      render: () => Vue.h(Component, { ref, ...state }, () => children),
    });
    app.mount(host);
    await Vue.nextTick();
    await flush();
    return {
      handle: () => ref.value,
      rootEl: () => host.firstElementChild,
      setProps: async (next) => {
        Object.assign(state, next);
        await Vue.nextTick();
        await flush();
      },
      run: async (fn) => {
        await fn();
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
        return h(Component, { ref: 'comp', props: this.p }, [children]);
      },
    }).$mount(host.appendChild(window.document.createElement('div')));
    await Vue.nextTick();
    await flush();
    return {
      handle: () => vm.$refs.comp.handle,
      rootEl: () => vm.$el,
      setProps: async (next) => {
        vm.p = { ...vm.p, ...next };
        await Vue.nextTick();
        await flush();
      },
      run: async (fn) => {
        await fn();
        await Vue.nextTick();
        await flush();
      },
      dispose: async () => {
        vm.$destroy();
        host.remove();
      },
    };
  }

  const tag = `pui-a11y-expand-${wcSeed++}`;
  window.customElements.define(tag, Component);
  const el = window.document.createElement(tag);
  el.textContent = children;
  Object.assign(el, initialProps);
  host.append(el);
  await flush();
  return {
    handle: () => el,
    // A plain root is the custom element. The target of the label is a button inside it.
    rootEl: () => (exportName === 'ControlLabelTarget' ? el.firstElementChild : el),
    setProps: async (next) => {
      Object.assign(el, next);
      await flush();
    },
    run: async (fn) => {
      await fn();
      await flush();
    },
    dispose: async () => {
      el.remove();
      host.remove();
    },
  };
}

function pointerClick(el) {
  el.dispatchEvent(
    new window.PointerEvent('pointerdown', {
      bubbles: true,
      composed: true,
      pointerId: 1,
      button: 0,
      clientX: 10,
      clientY: 10,
    })
  );
  el.dispatchEvent(
    new window.PointerEvent('pointerup', {
      bubbles: true,
      composed: true,
      pointerId: 1,
      button: 0,
      clientX: 10,
      clientY: 10,
    })
  );
  el.dispatchEvent(
    new window.MouseEvent('click', { bubbles: true, composed: true, button: 0, detail: 1 })
  );
}

const ARCHETYPES = {
  ProgressRange: `
    import { asAccessible, definePrototype } from '@proto.ui/core/authoring';
    export default definePrototype({
      name: 'a11y-progress-range',
      setup(def) {
        const props = def.props.define({
          min: { type: 'number', default: 0 },
          max: { type: 'number', default: 100 },
          value: { type: 'number', default: 40 },
          valueText: { type: 'string', default: '40%' },
          indeterminate: { type: 'boolean', default: false },
        });
        const valueNow = def.derive<number>('valueNow', (read) =>
          read.get(props.indeterminate) ? NaN : read.get(props.value)
        );
        const text = def.derive<string>('text', (read) =>
          read.get(props.indeterminate) ? '' : read.get(props.valueText)
        );
        const a11y = asAccessible();
        a11y.role('progressbar');
        a11y.state('valueMin', props.min);
        a11y.state('valueMax', props.max);
        a11y.state('valueNow', valueNow);
        a11y.state('valueText', text);
        return (r) => r.el('div', {}, [r.slot()]);
      },
    });
  `,
  MeterRange: `
    import { asAccessible, definePrototype } from '@proto.ui/core/authoring';
    export default definePrototype({
      name: 'a11y-meter-range',
      setup(def) {
        const props = def.props.define({
          min: { type: 'number', default: 0 },
          max: { type: 'number', default: 100 },
          value: { type: 'number', default: 75 },
          valueText: { type: 'string', default: '75 of 100' },
        });
        const a11y = asAccessible();
        a11y.role('meter');
        a11y.state('valueMin', props.min);
        a11y.state('valueMax', props.max);
        a11y.state('valueNow', props.value);
        a11y.state('valueText', props.valueText);
        return (r) => r.el('div', {}, [r.slot()]);
      },
    });
  `,
  SliderRange: `
    import { asAccessible, definePrototype } from '@proto.ui/core/authoring';
    export default definePrototype({
      name: 'a11y-slider-range',
      setup(def) {
        const props = def.props.define({
          min: { type: 'number', default: 0 },
          max: { type: 'number', default: 100 },
          value: { type: 'number', default: 25.5 },
          valueText: { type: 'string', default: '25.5%' },
          orientation: {
            type: 'enum',
            options: ['horizontal', 'vertical'],
            default: 'horizontal',
          },
          unbounded: { type: 'boolean', default: false },
        });
        const valueNow = def.derive<number>('valueNow', (read) =>
          read.get(props.unbounded) ? NaN : read.get(props.value)
        );
        const text = def.derive<string>('text', (read) =>
          read.get(props.unbounded) ? '' : read.get(props.valueText)
        );
        const a11y = asAccessible();
        a11y.role('slider');
        a11y.state('valueMin', props.min);
        a11y.state('valueMax', props.max);
        a11y.state('valueNow', valueNow);
        a11y.state('valueText', text);
        a11y.state('orientation', props.orientation);
        return (r) => r.el('div', {}, [r.slot()]);
      },
    });
  `,
  LiveRegionDynamicRole: `
    import { asAccessible, definePrototype } from '@proto.ui/core/authoring';
    export default definePrototype({
      name: 'a11y-live-region-role',
      setup(def) {
        const props = def.props.define({
          politeness: { type: 'enum', options: ['polite', 'assertive'], default: 'polite' },
          atomic: { type: 'boolean', default: true },
        });
        const role = def.derive<'status' | 'alert'>('role', (read) =>
          read.get(props.politeness) === 'assertive' ? 'alert' : 'status'
        );
        const a11y = asAccessible();
        a11y.role(role);
        a11y.state('live', props.politeness);
        a11y.state('atomic', props.atomic);
        return (r) => r.el('div', {}, [r.slot()]);
      },
    });
  `,
  SeparatorDynamicRole: `
    import { asAccessible, definePrototype } from '@proto.ui/core/authoring';
    export default definePrototype({
      name: 'a11y-separator-role',
      setup(def) {
        const props = def.props.define({
          decorative: { type: 'boolean', default: true },
          orientation: {
            type: 'enum',
            options: ['horizontal', 'vertical'],
            default: 'horizontal',
          },
        });
        const role = def.derive<'' | 'separator'>('role', (read) =>
          read.get(props.decorative) ? '' : 'separator'
        );
        const a11y = asAccessible();
        a11y.role(role);
        a11y.state('orientation', props.orientation);
        return (r) => r.el('div', {});
      },
    });
  `,
  DialogDynamicRole: `
    import { asAccessible, definePrototype } from '@proto.ui/core/authoring';
    export default definePrototype({
      name: 'a11y-dialog-role',
      setup(def) {
        const props = def.props.define({
          alert: { type: 'boolean', default: false },
          modal: { type: 'boolean', default: true },
        });
        const role = def.derive<'dialog' | 'alertdialog'>('role', (read) =>
          read.get(props.alert) ? 'alertdialog' : 'dialog'
        );
        const a11y = asAccessible();
        a11y.role(role);
        a11y.state('modal', props.modal);
        return (r) => r.el('div', {}, [r.slot()]);
      },
    });
  `,
  DynamicControlLabel: `
    import { asControlLabel, definePrototype } from '@proto.ui/core/authoring';
    export default definePrototype({
      name: 'a11y-dynamic-label',
      setup(def) {
        const props = def.props.define({
          naming: { type: 'boolean', default: true },
          activation: { type: 'boolean', default: true },
        });
        asControlLabel().label({ naming: props.naming, activation: props.activation });
        return (r) => r.el('span', {}, [r.slot()]);
      },
    });
  `,
  StateDrivenControlLabel: `
    import { asControlLabel, definePrototype } from '@proto.ui/core/authoring';
    export default definePrototype({
      name: 'a11y-state-label',
      setup(def) {
        const naming = def.state.define<boolean>('naming', { initialize: () => true });
        const activation = def.state.define<boolean>('activation', { initialize: () => true });
        asControlLabel().label({ naming, activation });
        def.expose.action(
          'setModes',
          def.action<[boolean, boolean], void>('setModes', (run, nextNaming, nextActivation) => {
            run.set(naming, nextNaming);
            run.set(activation, nextActivation);
          })
        );
        return (r) => r.el('span', {}, [r.slot()]);
      },
    });
  `,
  ControlLabelTarget: `
    import { asControlLabel, definePrototype } from '@proto.ui/core/authoring';
    export default definePrototype({
      name: 'a11y-label-target',
      setup(def) {
        const count = def.state.define<number>('count', { initialize: () => 0 });
        const activate = def.action('activate', (run) => run.set(count, run.get(count) + 1));
        asControlLabel().target(activate);
        def.expose.state('count', count);
        return (r) => r.el('button', {}, [r.slot()]);
      },
    });
  `,
};

test('conditional range inputs withdraw and restore current facts across hosts', async () => {
  const source = `
    import { asAccessible, definePrototype } from '@proto.ui/core/authoring';
    export default definePrototype({
      name: 'conditional-range',
      setup(def) {
        const props = def.props.define({
          active: { type: 'boolean', default: true },
          value: { type: 'number', default: 0 },
          axis: { type: 'enum', options: ['vertical', 'horizontal'], default: 'vertical' },
        });
        const a11y = asAccessible();
        a11y.state('valueMin', props.value, { when: props.active });
        a11y.state('valueMax', props.value, { when: props.active });
        a11y.state('valueNow', props.value, { when: props.active });
        a11y.state('orientation', props.axis, { when: props.active });
        return (r) => r.el('div');
      },
    });
  `;
  const ir = produce(source, 'ConditionalRange');
  for (const [target, emit] of Object.entries(WEB_EMITTERS)) {
    const view = await mountCompiled(target, emit(ir), 'ConditionalRange');
    try {
      const facts = () =>
        ['valuemin', 'valuemax', 'valuenow', 'orientation'].map((name) =>
          view.rootEl().getAttribute(`aria-${name}`)
        );
      assert.deepEqual(facts(), ['0', '0', '0', 'vertical'], target);
      await view.setProps({ active: false, value: 5, axis: 'horizontal' });
      assert.deepEqual(facts(), [null, null, null, null], target);
      await view.setProps({ active: true });
      assert.deepEqual(facts(), ['5', '5', '5', 'horizontal'], target);
    } finally {
      await view.dispose();
    }
  }
  assert.match(emitGpui(ir), /is_finite\(\)/);
  const dart = emitFlutter(ir, { onWarning() {} });
  assert.match(dart, /minValue:.*\.isFinite/);
  assert.match(dart, /maxValue:.*\.isFinite/);
  for (const invalid of ['props.value', 'true']) {
    const result = produce(source.replace('when: props.active', `when: ${invalid}`), 'BadGuard', {
      expectProduced: false,
    });
    assert.equal(result.status, 'unavailable');
  }
});

const irs = Object.fromEntries(
  Object.entries(ARCHETYPES).map(([name, source]) => [name, produce(source, name)])
);

test('strict native TypeScript typechecking passes for all range, dynamic role, and dynamic control-label archetypes across all 4 Web targets', () => {
  for (const [target, emit] of Object.entries(WEB_EMITTERS)) {
    const modules = Object.values(irs).map((ir) => emit(ir));
    typecheckNativeModule(modules, target);
  }
});

test('live DOM projection across React, Vue 3, Vue 2, and Web Components for range/orientation states and dynamic roles', async () => {
  for (const [target, emit] of Object.entries(WEB_EMITTERS)) {
    // 1. Slider range & orientation + non-finite / empty withdrawal
    const slider = await mountCompiled(
      target,
      emit(irs.SliderRange),
      'SliderRange',
      {
        min: 0,
        max: 100,
        value: 25.5,
        valueText: '25.5%',
        orientation: 'horizontal',
        unbounded: false,
      },
      'Thumb'
    );
    try {
      assert.equal(slider.rootEl().getAttribute('role'), 'slider', `${target} slider role`);
      assert.equal(slider.rootEl().getAttribute('aria-valuemin'), '0', `${target} valuemin`);
      assert.equal(slider.rootEl().getAttribute('aria-valuemax'), '100', `${target} valuemax`);
      assert.equal(slider.rootEl().getAttribute('aria-valuenow'), '25.5', `${target} valuenow`);
      assert.equal(slider.rootEl().getAttribute('aria-valuetext'), '25.5%', `${target} valuetext`);
      assert.equal(
        slider.rootEl().getAttribute('aria-orientation'),
        'horizontal',
        `${target} orientation`
      );

      await slider.setProps({ unbounded: true, orientation: 'vertical' });
      assert.equal(
        slider.rootEl().getAttribute('aria-valuenow'),
        null,
        `${target} NaN withdraws aria-valuenow`
      );
      assert.equal(
        slider.rootEl().getAttribute('aria-valuetext'),
        null,
        `${target} empty string withdraws aria-valuetext`
      );
      assert.equal(
        slider.rootEl().getAttribute('aria-orientation'),
        'vertical',
        `${target} updated orientation`
      );

      await slider.setProps({ unbounded: false, value: 80, valueText: '80%' });
      assert.equal(slider.rootEl().getAttribute('aria-valuenow'), '80', `${target} restored now`);
      assert.equal(
        slider.rootEl().getAttribute('aria-valuetext'),
        '80%',
        `${target} restored text`
      );
    } finally {
      await slider.dispose();
    }

    // 2. LiveRegion dynamic role ('status' <-> 'alert')
    const live = await mountCompiled(
      target,
      emit(irs.LiveRegionDynamicRole),
      'LiveRegionDynamicRole',
      { politeness: 'polite', atomic: true },
      'Saved'
    );
    try {
      assert.equal(live.rootEl().getAttribute('role'), 'status', `${target} polite role`);
      assert.equal(live.rootEl().getAttribute('aria-live'), 'polite', `${target} polite live`);
      await live.setProps({ politeness: 'assertive', atomic: false });
      assert.equal(live.rootEl().getAttribute('role'), 'alert', `${target} assertive role`);
      assert.equal(
        live.rootEl().getAttribute('aria-live'),
        'assertive',
        `${target} assertive live`
      );
      assert.equal(live.rootEl().getAttribute('aria-atomic'), 'false', `${target} atomic false`);
    } finally {
      await live.dispose();
    }

    // 3. Separator dynamic role ('' <-> 'separator' attribute removal and restoration)
    const sep = await mountCompiled(
      target,
      emit(irs.SeparatorDynamicRole),
      'SeparatorDynamicRole',
      { decorative: true, orientation: 'horizontal' },
      ''
    );
    try {
      assert.equal(sep.rootEl().getAttribute('role'), null, `${target} decorative omits role`);
      await sep.setProps({ decorative: false, orientation: 'vertical' });
      assert.equal(sep.rootEl().getAttribute('role'), 'separator', `${target} semantic role`);
      assert.equal(
        sep.rootEl().getAttribute('aria-orientation'),
        'vertical',
        `${target} separator orientation`
      );
      await sep.setProps({ decorative: true });
      assert.equal(sep.rootEl().getAttribute('role'), null, `${target} role withdrawn again`);
    } finally {
      await sep.dispose();
    }

    // 4. Dialog dynamic role ('dialog' <-> 'alertdialog')
    const dialog = await mountCompiled(
      target,
      emit(irs.DialogDynamicRole),
      'DialogDynamicRole',
      { alert: false, modal: true },
      'Body'
    );
    try {
      assert.equal(dialog.rootEl().getAttribute('role'), 'dialog', `${target} dialog role`);
      await dialog.setProps({ alert: true });
      assert.equal(
        dialog.rootEl().getAttribute('role'),
        'alertdialog',
        `${target} alertdialog role`
      );
    } finally {
      await dialog.dispose();
    }
  }
});

test('Web Components removes withdrawable aria-orientation and range attributes when undefined or empty', async () => {
  const { emitWebComponents } = await import('@proto.ui/compiler/targets/web-components');
  const { typecheckNativeModule } = await import('./fixtures/typecheck-native.mjs');

  const sepCode = emitWebComponents(irs.SeparatorDynamicRole);
  typecheckNativeModule(sepCode, 'web-components');
  assert.match(sepCode, /attribute\("aria-orientation", .*undefined/);
  assert.doesNotMatch(sepCode, /setAttribute\("aria-orientation",[^)]*"undefined"/);

  const sliderCode = emitWebComponents(irs.SliderRange);
  typecheckNativeModule(sliderCode, 'web-components');
  for (const attr of [
    'aria-valuemin',
    'aria-valuemax',
    'aria-valuenow',
    'aria-valuetext',
    'aria-orientation',
  ]) {
    assert.match(sliderCode, new RegExp(`attribute\\("${attr}", .*undefined`), attr);
  }

  // Exercise empty-string orientation withdrawal in live DOM on Web Components
  // (mirrors Base Separator setting orientation to '' when decorative=true).
  const src = { file: 'withdrawable-orientation.proto.ts', start: 0, end: 1 };
  const bind = (id, type) => ({ id, name: id, type, source: src });
  const withdrawableOrientationIR = {
    version: 6,
    id: 'withdrawable-orientation',
    name: 'WithdrawableOrientation',
    source: src,
    props: [
      { ...bind('decorative', 'bool'), default: { kind: 'bool', value: true } },
      {
        ...bind('orientation', 'text'),
        options: ['horizontal', 'vertical'],
        default: { kind: 'text', value: 'horizontal' },
      },
    ],
    consumes: [],
    provides: [],
    fields: [],
    signals: [],
    actions: [],
    projections: [],
    tasks: [],
    created: [],
    types: [],
    keys: [],
    externs: [],
    components: [],
    capabilities: [
      {
        kind: 'accessible',
        source: src,
        inputs: [
          { name: 'role', fn: 'roleFn' },
          { name: 'orientation', fn: 'orientFn' },
        ],
      },
    ],
    behaviors: [
      {
        binding: bind('roleFn', 'text'),
        phase: 'pure',
        params: [],
        dependencies: ['decorative'],
        body: [
          {
            kind: 'return',
            source: src,
            value: {
              kind: 'cond',
              test: { kind: 'prop', id: 'decorative' },
              then: { kind: 'lit', value: { kind: 'text', value: '' } },
              else: { kind: 'lit', value: { kind: 'text', value: 'separator' } },
            },
          },
        ],
      },
      {
        binding: bind('orientFn', 'text'),
        phase: 'pure',
        params: [],
        dependencies: ['decorative', 'orientation'],
        body: [
          {
            kind: 'return',
            source: src,
            value: {
              kind: 'cond',
              test: { kind: 'prop', id: 'decorative' },
              then: { kind: 'lit', value: { kind: 'text', value: '' } },
              else: { kind: 'prop', id: 'orientation' },
            },
          },
        ],
      },
    ],
    view: { kind: 'element', tag: 'div', source: src, children: [] },
  };
  const withdrawCode = emitWebComponents(withdrawableOrientationIR);
  typecheckNativeModule(withdrawCode, 'web-components');

  const sep = await mountCompiled(
    'web-components',
    withdrawCode,
    'WithdrawableOrientation',
    { decorative: true, orientation: 'vertical' },
    ''
  );
  try {
    assert.equal(sep.rootEl().hasAttribute('role'), false);
    assert.equal(sep.rootEl().hasAttribute('aria-orientation'), false);
    await sep.setProps({ decorative: false, orientation: 'vertical' });
    assert.equal(sep.rootEl().getAttribute('role'), 'separator');
    assert.equal(sep.rootEl().getAttribute('aria-orientation'), 'vertical');
    await sep.setProps({ decorative: true, orientation: 'vertical' });
    assert.equal(sep.rootEl().hasAttribute('role'), false);
    assert.equal(sep.rootEl().hasAttribute('aria-orientation'), false);
  } finally {
    await sep.dispose();
  }
});

test('live dynamic BoolIn control-label toggles aria-labelledby and pointer activation across React, Vue 3, Vue 2, and Web Components', async () => {
  for (const [target, emit] of Object.entries(WEB_EMITTERS)) {
    const labelCode = emit(irs.DynamicControlLabel);
    const stateLabelCode = emit(irs.StateDrivenControlLabel);
    const targetCode = emit(irs.ControlLabelTarget);

    // Prop-driven BoolIn control-label
    const assoc1 = Object.freeze({ controlLabel: createControlLabelRef() });
    const ctrl1 = await mountCompiled(
      target,
      targetCode,
      'ControlLabelTarget',
      { instanceAssociations: assoc1 },
      'Control'
    );
    const lbl1 = await mountCompiled(
      target,
      labelCode,
      'DynamicControlLabel',
      { instanceAssociations: assoc1, naming: true, activation: true },
      'Volume'
    );
    try {
      await flush();
      const labelId = lbl1.rootEl().getAttribute('id');
      assert.ok(labelId, `${target} label assigns id for naming`);
      assert.equal(
        ctrl1.rootEl().getAttribute('aria-labelledby'),
        labelId,
        `${target} initial aria-labelledby`
      );

      await ctrl1.run(() => pointerClick(lbl1.rootEl()));
      assert.equal(ctrl1.handle().count, 1, `${target} initial label activation increments target`);

      await lbl1.setProps({ naming: false, activation: false });
      assert.equal(
        ctrl1.rootEl().getAttribute('aria-labelledby'),
        null,
        `${target} disabling naming removes aria-labelledby`
      );
      await ctrl1.run(() => pointerClick(lbl1.rootEl()));
      assert.equal(
        ctrl1.handle().count,
        1,
        `${target} disabling activation suppresses target activation`
      );

      await lbl1.setProps({ naming: true, activation: true });
      assert.equal(
        ctrl1.rootEl().getAttribute('aria-labelledby'),
        lbl1.rootEl().getAttribute('id'),
        `${target} re-enabling naming restores aria-labelledby`
      );
      await ctrl1.run(() => pointerClick(lbl1.rootEl()));
      assert.equal(
        ctrl1.handle().count,
        2,
        `${target} re-enabling activation restores target activation`
      );
    } finally {
      await lbl1.dispose();
      await ctrl1.dispose();
    }

    // State-driven BoolIn control-label (mutated via exposed action)
    const assoc2 = Object.freeze({ controlLabel: createControlLabelRef() });
    const ctrl2 = await mountCompiled(
      target,
      targetCode,
      'ControlLabelTarget',
      { instanceAssociations: assoc2 },
      'Control'
    );
    const lbl2 = await mountCompiled(
      target,
      stateLabelCode,
      'StateDrivenControlLabel',
      { instanceAssociations: assoc2 },
      'Brightness'
    );
    try {
      await flush();
      assert.equal(
        ctrl2.rootEl().getAttribute('aria-labelledby'),
        lbl2.rootEl().getAttribute('id'),
        `${target} state label initial naming`
      );

      await lbl2.run(() => lbl2.handle().setModes(false, false));
      assert.equal(
        ctrl2.rootEl().getAttribute('aria-labelledby'),
        null,
        `${target} state label disables naming`
      );
      await ctrl2.run(() => pointerClick(lbl2.rootEl()));
      assert.equal(ctrl2.handle().count, 0, `${target} state label disables activation`);

      await lbl2.run(() => lbl2.handle().setModes(true, true));
      assert.equal(
        ctrl2.rootEl().getAttribute('aria-labelledby'),
        lbl2.rootEl().getAttribute('id'),
        `${target} state label restores naming`
      );
      await ctrl2.run(() => pointerClick(lbl2.rootEl()));
      assert.equal(ctrl2.handle().count, 1, `${target} state label restores activation`);
    } finally {
      await lbl2.dispose();
      await ctrl2.dispose();
    }
  }
});

test('non-web targets: Flutter and GPUI map value ranges natively and fail closed on the rest', () => {
  const flutterValueTextIr = produce(
    `
    import { asAccessible, definePrototype } from '@proto.ui/core/authoring';
    export default definePrototype({
      name: 'flutter-valuetext',
      setup(def) {
        const props = def.props.define({ text: { type: 'string', default: '50%' } });
        asAccessible().state('valueText', props.text);
        return (r) => r.el('div', {}, ['Progress']);
      },
    });
  `,
    'FlutterValueText'
  );
  const flutterDart = emitFlutter(flutterValueTextIr);
  assert.match(flutterDart, /Semantics\(/);
  assert.match(flutterDart, /value:.*\.isEmpty \? null :/);

  // Flutter maps minValue/maxValue strings and a finite value fallback to native Semantics.
  const progressRange = emitFlutter(irs.ProgressRange, { onWarning: () => {} });
  assert.match(progressRange, /SemanticsRole\.progressBar/);
  assert.match(progressRange, /minValue: .*protoFormatNumber\(/);
  assert.match(progressRange, /maxValue: .*protoFormatNumber\(/);
  assert.match(progressRange, /isFinite/);

  const meterWarnings = [];
  const meterDart = emitFlutter(irs.MeterRange, {
    onWarning: (warning) => meterWarnings.push(warning.message),
  });
  assert.ok(meterWarnings.some((message) => message.includes('accessible meter role')));
  assert.match(meterDart, /minValue:/);
  assert.match(meterDart, /maxValue:/);
  assert.doesNotMatch(meterDart, /SemanticsRole/);

  // Flutter Semantics has no orientation property: compile the range and warn on orientation.
  const orientationWarnings = [];
  const orientationStripped = structuredClone(irs.SliderRange);
  delete orientationStripped.capabilities[0].meta;
  const orientationDart = emitFlutter(orientationStripped, {
    onWarning: (warning) => orientationWarnings.push(warning.message),
  });
  assert.ok(
    orientationWarnings.some((message) => message.includes('without its accessible orientation'))
  );
  assert.match(orientationDart, /Semantics\(/);

  // Supported dynamic Semantics roles (status, alert) lower natively; atomic only warns.
  const liveWarnings = [];
  const liveDart = emitFlutter(irs.LiveRegionDynamicRole, {
    onWarning: (warning) => liveWarnings.push(warning.message),
  });
  assert.match(liveDart, /SemanticsRole\.status/);
  assert.match(liveDart, /SemanticsRole\.alert/);
  assert.ok(liveWarnings.some((message) => message.includes('without its accessible atomic')));

  assert.match(
    emitGpui(flutterValueTextIr),
    /if !__pui_value\.is_empty\(\) \{\s+node = node\.aria_value/
  );
  const meter = structuredClone(irs.MeterRange);
  const { source } = meter.capabilities[0];
  delete meter.capabilities[0].meta;
  const range = emitGpui(meter);
  for (const property of ['numeric_value', 'min_numeric_value', 'max_numeric_value'])
    assert.match(range, new RegExp(`is_finite\\(\\) \\{\\s+node = node\\.aria_${property}\\(`));

  // A GPUI element has no id that a relation could name. A part works without `controls`, but not
  // without its name.
  meter.capabilities[0].meta = { relations: [{ key: 'controls', target: 'elsewhere' }] };
  const unrelated = [];
  assert.equal(emitGpui(meter, { onWarning: (warning) => unrelated.push(warning) }), range);
  assert.deepEqual(
    unrelated.map(({ code, message }) => [code, /without its accessible controls/.test(message)]),
    [['host-unexpressed', true]]
  );
  meter.capabilities[0].meta = { relations: [{ key: 'labelledBy', target: 'elsewhere' }] };
  assert.throws(
    () => emitGpui(meter),
    (error) =>
      error instanceof ComponentIRDiagnostic &&
      error.code === 'host-lowering' &&
      /only a part of a family can name or describe it/.test(error.message) &&
      error.source.start === source.start
  );

  // A role that changes to one that takes its name from its content needs an authored name.
  const statusOr = (other, name = '') =>
    produce(
      `
      import { asAccessible, definePrototype } from '@proto.ui/core/authoring';
      export default definePrototype({
        name: 'gpui-role',
        setup(def) {
          const props = def.props.define({
            role: { type: 'enum', options: ['status', '${other}'], default: 'status' },
          });
          const accessible = asAccessible();
          accessible.role(props.role);
          ${name}
          return (r) => r.el('div', {}, ['Part']);
        },
      });
    `,
      'GpuiRole'
    );
  assert.match(emitGpui(statusOr('alert')), /g::Role::Alert/);
  assert.match(emitGpui(statusOr('button', `accessible.name('Save');`)), /g::Role::Button/);
  assert.throws(
    () => emitGpui(statusOr('button')),
    (error) => error.code === 'host-lowering' && /a role that changes/.test(error.message)
  );
});

test('negative controls: producer and IR validation reject invalid roles, invalid orientation/range types, duplicates, and invalid control-label bindings', () => {
  const negativeCases = [
    ['invalid static role', `asAccessible().role('not-a-role' as any);`],
    ['empty static role', `asAccessible().role('' as any);`],
    ['numeric role', `asAccessible().role(42 as any);`],
    [
      'unbounded string dynamic role',
      `const role = def.state.define<string>('role', { initialize: () => 'status' });
       asAccessible().role(role as any);`,
    ],
    [
      'invalid dynamic role union member',
      `const role = def.state.define<'status' | 'bogus'>('role', { initialize: () => 'status' });
       asAccessible().role(role as any);`,
    ],
    [
      'duplicate static and dynamic role',
      `const role = def.state.define<'dialog' | 'alertdialog'>('role', { initialize: () => 'dialog' });
       const a = asAccessible();
       a.role('dialog');
       a.role(role);`,
    ],
    [
      'invalid orientation enum literal',
      `const ori = def.state.define<'diagonal'>('ori', { initialize: () => 'diagonal' });
       asAccessible().state('orientation', ori as any);`,
    ],
    [
      'string handle for valueNow',
      `const s = def.state.define<string>('s', { initialize: () => '50' });
       asAccessible().state('valueNow', s as any);`,
    ],
    [
      'number handle for valueText',
      `const n = def.state.define<number>('n', { initialize: () => 50 });
       asAccessible().state('valueText', n as any);`,
    ],
    [
      'non-boolean handle for control-label naming',
      `const s = def.state.define<string>('s', { initialize: () => 'true' });
       asControlLabel().label({ naming: s as any, activation: true });`,
    ],
    [
      'non-boolean handle for control-label activation',
      `const n = def.state.define<number>('n', { initialize: () => 1 });
       asControlLabel().label({ naming: true, activation: n as any });`,
    ],
    [
      'duplicate control-label.label',
      `const cl = asControlLabel();
       cl.label({ naming: true, activation: true });
       cl.label({ naming: false, activation: false });`,
    ],
  ];

  for (const [index, [label, body]] of negativeCases.entries()) {
    const source = `
      import { asAccessible, asControlLabel, definePrototype } from '@proto.ui/core/authoring';
      export default definePrototype({
        name: 'a11y-neg-${index}',
        setup(def) {
          ${body}
          return (r) => r.el('div');
        },
      });
    `;
    const result = produce(source, `Neg_${index}`, { expectProduced: false });
    assert.equal(result.status, 'unavailable', `expected rejection for: ${label}`);
    assert.ok(result.diagnostics.length > 0, `expected diagnostic for: ${label}`);
  }

  // Direct IR validation guards: reject invalid static role, dual static+dynamic role, and dual static+dynamic control-label.
  const badStaticRole = structuredClone(irs.MeterRange);
  badStaticRole.capabilities[0].meta = { role: 'not-a-role' };
  assert.throws(
    () => validateComponent(badStaticRole),
    (error) => error instanceof ComponentIRDiagnostic && error.code === 'ir-shape'
  );

  const dualRole = structuredClone(irs.LiveRegionDynamicRole);
  dualRole.capabilities[0].meta = { role: 'status' };
  assert.throws(
    () => validateComponent(dualRole),
    (error) => error instanceof ComponentIRDiagnostic && error.code === 'ir-shape'
  );

  const dualLabel = structuredClone(irs.DynamicControlLabel);
  dualLabel.capabilities[0].meta = { kind: 'label', naming: true };
  assert.throws(
    () => validateComponent(dualLabel),
    (error) => error instanceof ComponentIRDiagnostic && error.code === 'ir-shape'
  );

  const missingLabelKind = structuredClone(irs.DynamicControlLabel);
  delete missingLabelKind.capabilities[0].meta;
  assert.throws(
    () => validateComponent(missingLabelKind),
    (error) => error instanceof ComponentIRDiagnostic && error.code === 'ir-shape'
  );
});
