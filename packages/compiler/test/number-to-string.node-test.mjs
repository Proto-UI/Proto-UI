import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import test from 'node:test';
import { Window } from 'happy-dom';
import { AUTHORING_DECLARATIONS, createProtoProgram } from '../src/frontend.ts';
import { produceComponentIR } from '../src/producer.ts';
import { ComponentIRDiagnostic, validateComponent } from '../src/targets/validate.ts';
import { emitReact } from '../src/targets/react.ts';
import { emitVue2 } from '../src/targets/vue2.ts';
import { emitVue3 } from '../src/targets/vue3.ts';
import { emitWebComponents } from '../src/targets/web-components.ts';
import { emitFlutter } from '../src/targets/flutter.ts';
import { emitGpui } from '../src/targets/gpui.ts';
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

const ALL_EMITTERS = {
  ...WEB_EMITTERS,
  flutter: emitFlutter,
  gpui: emitGpui,
};

const flush = () => new Promise((resolve) => setImmediate(resolve));

function produce(source, publicName, { expectProduced = true } = {}) {
  const entry = path.join(import.meta.dirname, `__num_to_str_${publicName}.proto.ts`);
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

async function mountCompiled(target, code, exportName, initialProps = {}) {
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
      rootEl: () => host.firstElementChild,
      setProps: async (next) => {
        currentProps = { ...currentProps, ...next };
        await render();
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
      render: () => Vue.h(Component, { ref, ...state }),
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
      rootEl: () => vm.$el,
      setProps: async (next) => {
        vm.p = { ...vm.p, ...next };
        await Vue.nextTick();
        await flush();
      },
      dispose: async () => {
        vm.$destroy();
        host.remove();
      },
    };
  }

  const tag = `pui-num-str-${wcSeed++}`;
  window.customElements.define(tag, Component);
  const el = window.document.createElement(tag);
  Object.assign(el, initialProps);
  host.append(el);
  await flush();
  return {
    handle: () => el,
    rootEl: () => (el.shadowRoot ?? el).firstElementChild,
    setProps: async (next) => {
      Object.assign(el, next);
      await flush();
    },
    dispose: async () => {
      el.remove();
      host.remove();
    },
  };
}

const PORTABLE_FORMATTER_SOURCE = `
  import { definePrototype, text } from '@proto.ui/core/authoring';

  function formatWithFallback(value: number, authored: string, empty: boolean): string {
    if (authored !== '') return authored;
    return empty ? '' : text.fromNumber(value);
  }

  export default definePrototype({
    name: 'portable-number-text',
    setup(def) {
      const setupBaseline = text.fromNumber(50);
      const props = def.props.define({
        value: { type: 'number', default: 50 },
        valueText: { type: 'string', default: '' },
        indeterminate: { type: 'boolean', default: false },
      });
      const formatted = def.derive<string>('formatted', (read) =>
        formatWithFallback(
          read.get(props.value),
          read.get(props.valueText),
          read.get(props.indeterminate)
        )
      );
      const decorated = def.derive<string>('decorated', (read) =>
        '[' + setupBaseline + ' -> ' + text.fromNumber(read.get(props.value)) + ']'
      );
      def.expose.state('formatted', formatted);
      def.expose.state('decorated', decorated);
      return (r) => r.el('span', {}, [r.get(formatted)]);
    },
  });
`;

const PROGRESS_LIKE_SOURCE = `
  import { asAccessible, definePrototype, text } from '@proto.ui/core/authoring';

  function clamp(value: number, min: number, max: number): number {
    if (value < min) return min;
    if (value > max) return max;
    return value;
  }

  export default definePrototype({
    name: 'progress-number-text',
    setup(def) {
      const props = def.props.define({
        value: { type: 'number', default: 50 },
        min: { type: 'number', default: 0 },
        max: { type: 'number', default: 100 },
        valueText: { type: 'string', default: '' },
        indeterminate: { type: 'boolean', default: false },
      });
      const clamped = def.derive<number>('clamped', (read) =>
        clamp(read.get(props.value), read.get(props.min), read.get(props.max))
      );
      const valueNow = def.derive<number>('valueNow', (read) =>
        read.get(props.indeterminate) ? NaN : read.get(clamped)
      );
      const valueText = def.derive<string>('valueText', (read) => {
        const authored = read.get(props.valueText);
        if (authored !== '') return authored;
        return read.get(props.indeterminate) ? '' : text.fromNumber(read.get(clamped));
      });
      const a11y = asAccessible();
      a11y.role('progressbar');
      a11y.state('valueMin', props.min);
      a11y.state('valueMax', props.max);
      a11y.state('valueNow', valueNow);
      a11y.state('valueText', valueText);
      def.expose.state('value', clamped);
      def.expose.state('valueText', valueText);
      return (r) => r.el('div', {}, [r.get(valueText)]);
    },
  });
`;

test('text.fromNumber lowers to capOp IR, round-trips validation, and compiles cleanly across all 6 formal targets', () => {
  const ir = produce(PORTABLE_FORMATTER_SOURCE, 'PortableNumberText');
  assert.doesNotThrow(() => validateComponent(ir));

  const serialized = JSON.stringify(ir);
  assert.match(serialized, /"kind":"capOp","cap":"text","op":"fromNumber"/);

  for (const [target, emit] of Object.entries(ALL_EMITTERS)) {
    const code = emit(ir);
    assert.ok(code.length > 0, `${target} emitted non-empty output`);
    if (target in WEB_EMITTERS) {
      typecheckNativeModule(code, target);
      assert.match(code, /\bString\(/, `${target} emits String(...)`);
    } else if (target === 'flutter') {
      assert.match(code, /import 'proto_support\.dart';/, 'flutter imports proto_support.dart');
      assert.match(code, /\bprotoFormatNumber\(/, 'flutter emits protoFormatNumber(...)');
    } else if (target === 'gpui') {
      assert.match(code, /proto_ui_gpui_support/, 'gpui imports proto_ui_gpui_support');
      assert.match(code, /\bp::format_number\(/, 'gpui emits p::format_number(...)');
    }
  }
});

test('Progress-like 0.4 prototype with text.fromNumber compiles and runs accurately across React, Vue 3, Vue 2, and Web Components', async () => {
  const ir = produce(PROGRESS_LIKE_SOURCE, 'ProgressNumberText');

  for (const [target, emit] of Object.entries(WEB_EMITTERS)) {
    const code = emit(ir);
    typecheckNativeModule(code, target);

    const mounted = await mountCompiled(target, code, 'ProgressNumberText', {
      value: 50,
      min: 0,
      max: 100,
      valueText: '',
      indeterminate: false,
    });
    try {
      assert.equal(mounted.rootEl().getAttribute('role'), 'progressbar', `${target} role`);
      assert.equal(mounted.rootEl().getAttribute('aria-valuenow'), '50', `${target} initial now`);
      assert.equal(mounted.rootEl().getAttribute('aria-valuetext'), '50', `${target} initial text`);
      assert.equal(mounted.rootEl().textContent, '50', `${target} rendered 50`);
      assert.equal(mounted.handle().valueText, '50', `${target} exposed valueText`);

      await mounted.setProps({ value: -0 });
      assert.equal(mounted.rootEl().getAttribute('aria-valuenow'), '0', `${target} -0 now`);
      assert.equal(mounted.rootEl().getAttribute('aria-valuetext'), '0', `${target} -0 -> 0`);
      assert.equal(mounted.rootEl().textContent, '0', `${target} rendered -0 as 0`);

      await mounted.setProps({ value: 0 });
      assert.equal(mounted.rootEl().getAttribute('aria-valuenow'), '0', `${target} zero now`);
      assert.equal(mounted.rootEl().getAttribute('aria-valuetext'), '0', `${target} zero text`);
      assert.equal(mounted.rootEl().textContent, '0', `${target} rendered 0`);

      await mounted.setProps({ value: 12.5 });
      assert.equal(mounted.rootEl().getAttribute('aria-valuenow'), '12.5', `${target} float now`);
      assert.equal(mounted.rootEl().getAttribute('aria-valuetext'), '12.5', `${target} float text`);
      assert.equal(mounted.rootEl().textContent, '12.5', `${target} rendered 12.5`);

      await mounted.setProps({ min: -10, value: -3.25 });
      assert.equal(mounted.rootEl().getAttribute('aria-valuenow'), '-3.25', `${target} neg float`);
      assert.equal(
        mounted.rootEl().getAttribute('aria-valuetext'),
        '-3.25',
        `${target} neg float text`
      );
      assert.equal(mounted.rootEl().textContent, '-3.25', `${target} rendered -3.25`);

      await mounted.setProps({ valueText: 'Custom label' });
      assert.equal(
        mounted.rootEl().getAttribute('aria-valuetext'),
        'Custom label',
        `${target} authored valueText override`
      );
      assert.equal(mounted.rootEl().textContent, 'Custom label', `${target} rendered override`);

      await mounted.setProps({ valueText: '', indeterminate: true });
      assert.equal(
        mounted.rootEl().getAttribute('aria-valuenow'),
        null,
        `${target} indeterminate withdraws aria-valuenow`
      );
      assert.equal(
        mounted.rootEl().getAttribute('aria-valuetext'),
        null,
        `${target} indeterminate withdraws aria-valuetext`
      );
      assert.equal(mounted.rootEl().textContent, '', `${target} indeterminate empty text`);

      await mounted.setProps({ indeterminate: false, min: 0, max: 100, value: 75 });
      assert.equal(mounted.rootEl().getAttribute('aria-valuenow'), '75', `${target} restored 75`);
      assert.equal(
        mounted.rootEl().getAttribute('aria-valuetext'),
        '75',
        `${target} restored text 75`
      );
      assert.equal(mounted.rootEl().textContent, '75', `${target} rendered 75`);
    } finally {
      await mounted.dispose();
    }
  }
});

test('canonical numeric edge values match across all 4 Web targets and setup capture', async () => {
  const ir = produce(PORTABLE_FORMATTER_SOURCE, 'PortableNumberText');
  const cases = [
    [0, '0'],
    [-0, '0'],
    [50, '50'],
    [-42, '-42'],
    [12.5, '12.5'],
    [-3.25, '-3.25'],
    [1e-6, '0.000001'],
    [1e-7, '1e-7'],
    [1e20, '100000000000000000000'],
    [1e21, '1e+21'],
    [Number.NaN, 'NaN'],
    [Number.POSITIVE_INFINITY, 'Infinity'],
    [Number.NEGATIVE_INFINITY, '-Infinity'],
  ];

  for (const [target, emit] of Object.entries(WEB_EMITTERS)) {
    const code = emit(ir);
    const mounted = await mountCompiled(target, code, 'PortableNumberText', {
      value: 0,
      valueText: '',
      indeterminate: false,
    });
    try {
      for (const [input, expected] of cases) {
        await mounted.setProps({ value: input });
        assert.equal(
          mounted.rootEl().textContent,
          expected,
          `${target} formatted ${Object.is(input, -0) ? '-0' : String(input)}`
        );
        assert.equal(mounted.handle().formatted, expected, `${target} handle.formatted`);
        assert.equal(
          mounted.handle().decorated,
          `[50 -> ${expected}]`,
          `${target} setup baseline + runtime format`
        );
      }
    } finally {
      await mounted.dispose();
    }
  }
});

test('fail-closed diagnostics for wrong arity, non-number arguments, direct IR misuse, and shadowing', () => {
  const missingArg = produce(
    `
    import { definePrototype, text } from '@proto.ui/core/authoring';
    export default definePrototype({
      name: 'bad-missing-arg',
      setup(def) {
        const s = def.derive<string>('s', () => (text.fromNumber as unknown as () => string)());
        return (r) => r.el('span', {}, [r.get(s)]);
      },
    });
    `,
    'BadMissingArg',
    { expectProduced: false }
  );
  assert.notEqual(missingArg.status, 'produced');

  const extraArg = produce(
    `
    import { definePrototype, text } from '@proto.ui/core/authoring';
    export default definePrototype({
      name: 'bad-extra-arg',
      setup(def) {
        const s = def.derive<string>('s', () =>
          (text.fromNumber as unknown as (a: number, b: number) => string)(1, 2)
        );
        return (r) => r.el('span', {}, [r.get(s)]);
      },
    });
    `,
    'BadExtraArg',
    { expectProduced: false }
  );
  assert.notEqual(extraArg.status, 'produced');

  const wrongTypeSource = produce(
    `
    import { definePrototype, text } from '@proto.ui/core/authoring';
    export default definePrototype({
      name: 'bad-arg-type',
      setup(def) {
        const s = def.derive<string>('s', () => text.fromNumber('50' as unknown as number));
        return (r) => r.el('span', {}, [r.get(s)]);
      },
    });
    `,
    'BadArgType',
    { expectProduced: false }
  );
  assert.notEqual(wrongTypeSource.status, 'produced');

  const badSetupArg = produce(
    `
    import { definePrototype, text } from '@proto.ui/core/authoring';
    export default definePrototype({
      name: 'bad-setup-arg',
      setup() {
        const s = text.fromNumber('50' as unknown as number);
        return (r) => r.el('span', {}, [s]);
      },
    });
    `,
    'BadSetupArg',
    { expectProduced: false }
  );
  assert.notEqual(badSetupArg.status, 'produced');

  // Direct IR validation must also fail closed on wrong operand type and wrong arity.
  const src = { file: 'direct-ir.proto.ts', start: 0, end: 1 };
  const bind = (id, type) => ({ id, name: id, type, source: src });
  const makeIr = (args) => ({
    version: 6,
    id: 'direct-ir',
    name: 'DirectIr',
    source: src,
    props: [],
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
    capabilities: [],
    behaviors: [
      {
        binding: bind('out', 'text'),
        phase: 'pure',
        params: [],
        dependencies: [],
        body: [
          {
            kind: 'return',
            source: src,
            value: { kind: 'capOp', cap: 'text', op: 'fromNumber', args, source: src },
          },
        ],
      },
    ],
    view: {
      kind: 'element',
      tag: 'span',
      source: src,
      children: [{ kind: 'text', value: 'out', source: src }],
    },
  });

  assert.throws(
    () => validateComponent(makeIr([{ kind: 'lit', value: { kind: 'text', value: '50' } }])),
    (err) => err instanceof ComponentIRDiagnostic && err.code === 'type-mismatch'
  );
  assert.throws(
    () => validateComponent(makeIr([{ kind: 'lit', value: { kind: 'bool', value: true } }])),
    (err) => err instanceof ComponentIRDiagnostic && err.code === 'type-mismatch'
  );
  assert.throws(
    () => validateComponent(makeIr([])),
    (err) => err instanceof ComponentIRDiagnostic && err.code === 'wrong-arity'
  );

  // Shadowing `text` keeps author binding semantics rather than lowering to text.fromNumber,
  // while an aliased import of `@proto.ui/core/authoring`'s `text` still lowers to text.fromNumber.
  const shadowedRuntime = produce(
    `
    import { definePrototype } from '@proto.ui/core/authoring';
    function customFromNumber(n: number): string {
      return n > 0 ? 'pos' : 'nonpos';
    }
    const text = { fromNumber: customFromNumber };
    export default definePrototype({
      name: 'shadowed-text-runtime',
      setup(def) {
        const props = def.props.define({ n: { type: 'number', default: 1 } });
        const label = def.derive<string>('label', (read) => text.fromNumber(read.get(props.n)));
        return (r) => r.el('span', {}, [r.get(label)]);
      },
    });
    `,
    'ShadowedTextRuntime',
    { expectProduced: false }
  );
  assert.notEqual(shadowedRuntime.status, 'produced');

  const shadowedSetup = produce(
    `
    import { definePrototype } from '@proto.ui/core/authoring';
    const text = { fromNumber: (n: number): string => (n > 0 ? 'pos' : 'nonpos') };
    export default definePrototype({
      name: 'shadowed-text-setup',
      setup() {
        const label = text.fromNumber(5);
        return (r) => r.el('span', {}, [label]);
      },
    });
    `,
    'ShadowedTextSetup'
  );
  assert.doesNotMatch(JSON.stringify(shadowedSetup), /"op":"fromNumber"/);
  assert.match(JSON.stringify(shadowedSetup), /"value":"pos"/);

  const aliased = produce(
    `
    import { definePrototype, text as protoText } from '@proto.ui/core/authoring';
    export default definePrototype({
      name: 'aliased-text',
      setup(def) {
        const props = def.props.define({ n: { type: 'number', default: 7 } });
        const label = def.derive<string>('label', (read) =>
          protoText.fromNumber(read.get(props.n))
        );
        return (r) => r.el('span', {}, [r.get(label)]);
      },
    });
    `,
    'AliasedText'
  );
  assert.match(JSON.stringify(aliased), /"kind":"capOp","cap":"text","op":"fromNumber"/);
});

test('Flutter and GPUI support libraries provide canonical number formatting helpers and unused components omit them', () => {
  const dartSupport = readFileSync(
    new URL('../support/flutter/proto_support.dart', import.meta.url),
    'utf8'
  );
  assert.match(dartSupport, /String protoFormatNumber\(double value\)/);
  assert.match(dartSupport, /value == 0\.0\) return '0'/);
  assert.match(dartSupport, /endsWith\('\.0'\)/);

  const rustSupport = readFileSync(new URL('../support/gpui/src/lib.rs', import.meta.url), 'utf8');
  assert.match(rustSupport, /pub fn format_number\(value: f64\) -> String/);
  assert.match(rustSupport, /value == 0\.0/);
  assert.match(rustSupport, /"-Infinity"/);
  assert.match(rustSupport, /"Infinity"/);

  const plainIr = produce(
    `
    import { definePrototype } from '@proto.ui/core/authoring';
    export default definePrototype({
      name: 'plain-label',
      setup() {
        return (r) => r.el('span', {}, ['hello']);
      },
    });
    `,
    'PlainLabel'
  );
  assert.doesNotMatch(emitFlutter(plainIr), /protoFormatNumber/);
  assert.doesNotMatch(emitGpui(plainIr), /format_number/);
});
