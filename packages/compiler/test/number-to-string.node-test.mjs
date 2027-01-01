import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { Window } from 'happy-dom';
import { list } from '../../core/src/authoring.ts';
import { AUTHORING_DECLARATIONS, createProtoProgram } from '../src/frontend.ts';
import { call, identifier, lowerExpression, printExpression } from '../src/emit/typescript-ast.ts';
import { produceComponentIR } from '../src/producer.ts';
import { ComponentIRDiagnostic, validateComponent } from '../src/targets/validate.ts';
import { emitReact } from '../src/targets/react.ts';
import { emitVue2 } from '../src/targets/vue2.ts';
import { emitVue3 } from '../src/targets/vue3.ts';
import { emitWebComponents } from '../src/targets/web-components.ts';
import { emitFlutter } from '../src/targets/flutter.ts';
import { emitGpui } from '../src/targets/gpui.ts';
import { typecheckNativeModule } from './fixtures/typecheck-native.mjs';
import { listPosition, listPositionCases } from './fixtures/list-position.mjs';
import { plainValue, plainValueCases } from './fixtures/plain-value.mjs';
import { numberWords, numberWordsCases } from './fixtures/number-words.mjs';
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

test('editor offsets preserve scalar text in recorded setup and reactive Web output', async (t) => {
  const source = `
    import { definePrototype, text } from '@proto.ui/core/authoring';
    export default definePrototype({ name: 'editor-range', setup(def) {
      const seed = text.sliceUtf16(text.trim(' 🦀 '), 0, text.utf16Length('🦀'));
      const props = def.props.define({
        value: {type: 'string', default: ''},
        start: {type: 'number', default: 0},
        end: {type: 'number', default: 0},
        kept: {type: 'string', default: '🦀abe\\u0301'},
      });
      const label = def.derive<string>('label', read => {
        const value = text.keep(text.trim(read.get(props.value)), read.get(props.kept));
        const piece = text.sliceUtf16(value, read.get(props.start), read.get(props.end));
        return seed + ':' + text.fromNumber(text.utf16Length(value)) + ':' + piece;
      });
      return view => view.el('span', {}, [view.get(label)]);
    }});`;
  const ir = produce(source, 'EditorRange');
  validateComponent(ir);
  assert.match(emitGpui(ir), /p::slice_utf16\(/);
  assert.match(emitFlutter(ir), /protoSliceUtf16\(/);
  for (const [target, emit] of Object.entries(WEB_EMITTERS))
    await t.test(target, async () => {
      const code = emit(ir);
      typecheckNativeModule(code, target);
      const mounted = await mountCompiled(target, code, 'EditorRange', {
        value: '\uFEFFa-🦀b\n',
        start: 1.5,
        end: -1,
      });
      try {
        assert.equal(mounted.rootEl().textContent, '🦀:4:🦀');
        await mounted.setProps({ start: 2, end: 8 });
        assert.equal(mounted.rootEl().textContent, '🦀:4:\uFFFDb');
        await mounted.setProps({ start: 3, end: 1 });
        assert.equal(mounted.rootEl().textContent, '🦀:4:');
        await mounted.setProps({ value: ' e\u0301 ', start: 0, end: 2 });
        assert.equal(mounted.rootEl().textContent, '🦀:2:e\u0301');
      } finally {
        await mounted.dispose();
      }
    });
  for (const [code, change] of [
    [
      'type-mismatch',
      (args) => {
        args[2] = args[0];
      },
    ],
    [
      'wrong-arity',
      (args) => {
        args.pop();
      },
    ],
  ]) {
    const invalid = JSON.parse(JSON.stringify(ir), (_key, part) => {
      if (part?.kind === 'capOp' && part.cap === 'text' && part.op === 'sliceUtf16')
        change(part.args);
      return part;
    });
    assert.throws(
      () => validateComponent(invalid),
      (err) => err instanceof ComponentIRDiagnostic && err.code === code
    );
  }
});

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
  const fromBits = (bits) => new Float64Array(new BigUint64Array([bits]).buffer)[0];
  const cases = [
    [0, '0'],
    [-0, '0'],
    [50, '50'],
    [-42, '-42'],
    [12.5, '12.5'],
    [-3.25, '-3.25'],
    [1e-4, '0.0001'],
    [1e-6, '0.000001'],
    [1e-7, '1e-7'],
    [1e20, '100000000000000000000'],
    [1e21, '1e+21'],
    [fromBits(0x4310000000000001n), '1125899906842624.2'],
    [fromBits(0x430db3531b0de00an), '1044992980270081.2'],
    [fromBits(0xc31c6bf480610c01n), '-1999999304483584.2'],
    [fromBits(0x0000000000000001n), '5e-324'],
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

  const rustSupportLib = readFileSync(
    new URL('../support/gpui/src/lib.rs', import.meta.url),
    'utf8'
  );
  assert.match(rustSupportLib, /pub use number_format::format_number;/);

  const rustNumberFormat = readFileSync(
    new URL('../support/gpui/src/number_format.rs', import.meta.url),
    'utf8'
  );
  assert.match(rustNumberFormat, /pub fn format_number\(value: f64\) -> String/);
  assert.match(rustNumberFormat, /value == 0\.0/);
  assert.match(rustNumberFormat, /"-Infinity"/);
  assert.match(rustNumberFormat, /"Infinity"/);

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

test('GPUI Rust format_number matches ECMAScript String(value) on exact tie-breaking, subnormal, and boundary vectors under rustc', (t) => {
  const rustc = process.env.PUI_RUSTC ?? 'rustc';
  const available = spawnSync(rustc, ['--version'], { encoding: 'utf8' });
  if (available.status !== 0) {
    if (process.env.PROTO_UI_REQUIRE_RUST_TOOLS === '1') {
      assert.fail(`rustc is required when PROTO_UI_REQUIRE_RUST_TOOLS=1: ${available.stderr}`);
    }
    t.skip('Set PUI_RUSTC or install rustc to execute Rust format_number parity checks.');
    return;
  }

  const numberFormatPath = path.resolve(
    import.meta.dirname,
    '../support/gpui/src/number_format.rs'
  );
  const tmpDir = mkdtempSync(path.join(os.tmpdir(), 'pui-num-fmt-'));
  t.after(() => rmSync(tmpDir, { recursive: true, force: true }));

  const unitBin = path.join(tmpDir, 'number_format_tests');
  const unitCompile = spawnSync(
    rustc,
    ['--edition=2021', '--test', numberFormatPath, '-o', unitBin],
    { encoding: 'utf8' }
  );
  assert.equal(unitCompile.status, 0, unitCompile.stderr);
  const unitRun = spawnSync(unitBin, [], { encoding: 'utf8' });
  assert.equal(unitRun.status, 0, `${unitRun.stdout}\n${unitRun.stderr}`);

  const vectors = [
    0x0000000000000000n,
    0x8000000000000000n,
    0x0000000000000001n,
    0x8000000000000001n,
    0x000fffffffffffffn,
    0x0010000000000000n,
    0x0010000000000001n,
    0x3ff0000000000000n,
    0x3ff0000000000001n,
    0x3fefffffffffffffn,
    0x4310000000000000n,
    0x4310000000000001n,
    0x4310000000000002n,
    0x4310000000000003n,
    0x430db3531b0de00an,
    0xc31c6bf480610c01n,
    0x7fefffffffffffffn,
    0xffefffffffffffffn,
    0x7ff0000000000000n,
    0xfff0000000000000n,
    0x7ff8000000000000n,
  ];
  const f64 = new Float64Array(1);
  const u64 = new BigUint64Array(f64.buffer);
  for (const num of [
    0.1, 0.2, 0.3, 1e-4, 1e-6, 1e-7, 1e20, 1e21, -1e21, 9007199254740991, 9007199254740992,
  ]) {
    f64[0] = num;
    const base = u64[0];
    for (let d = -2n; d <= 2n; d++) vectors.push(base + d);
  }
  let state = 0x9e3779b97f4a7c15n;
  for (let i = 0; i < 1000; i++) {
    state ^= state >> 12n;
    state ^= (state << 25n) & 0xffffffffffffffffn;
    state ^= state >> 27n;
    vectors.push((state * 0x2545f4914f6cdd1dn) & 0xffffffffffffffffn);
  }

  const harnessPath = path.join(tmpDir, 'parity.rs');
  const harnessBin = path.join(tmpDir, 'parity_bin');
  const modSource = readFileSync(numberFormatPath, 'utf8');
  writeFileSync(
    harnessPath,
    `mod number_format {\n${modSource}\n}\nfn main() {\n  let bits: &[u64] = &[\n${vectors
      .map((b) => `    0x${b.toString(16)}u64,`)
      .join(
        '\n'
      )}\n  ];\n  for &b in bits {\n    println!("{}", number_format::format_number(f64::from_bits(b)));\n  }\n}\n`
  );
  const harnessCompile = spawnSync(rustc, ['--edition=2021', harnessPath, '-o', harnessBin], {
    encoding: 'utf8',
  });
  assert.equal(harnessCompile.status, 0, harnessCompile.stderr);
  const harnessRun = spawnSync(harnessBin, [], { encoding: 'utf8' });
  assert.equal(harnessRun.status, 0, harnessRun.stderr);
  const actualLines = harnessRun.stdout.trimEnd().split('\n');
  assert.equal(actualLines.length, vectors.length);
  for (let i = 0; i < vectors.length; i++) {
    u64[0] = vectors[i];
    const expected = String(f64[0]);
    assert.equal(
      actualLines[i],
      expected,
      `mismatch at vector ${i} (0x${vectors[i].toString(16).padStart(16, '0')})`
    );
  }
});

const LIST_OPERATIONS_SOURCE = `import { definePrototype, list } from '@proto.ui/core/authoring';
export default definePrototype({
  name: 'list-operations-probe',
  setup(def) {
    const props = def.props.define({
      values: { type: 'string-list', default: ['', 'a', 'b', 'a'], empty: 'fallback' },
      item: { type: 'string', default: 'b', empty: 'fallback' },
    });
    const copied = def.derive('copied', read => list.copy(read.get(props.values)));
    const unique = def.derive('unique', read => list.unique(read.get(props.values)));
    const without = def.derive('without', read => list.without(read.get(props.values), ''));
    const appended = def.derive('appended', read => list.append(read.get(props.values), read.get(props.item)));
    const taken = def.derive('taken', read => list.take(read.get(props.values), 2));
    const hasItem = def.derive('hasItem', read => list.contains(read.get(props.values), read.get(props.item)));
    def.expose.state('copied', copied);
    def.expose.state('unique', unique);
    def.expose.state('without', without);
    def.expose.state('appended', appended);
    def.expose.state('taken', taken);
    def.expose.state('hasItem', hasItem);
    return (r) => r.el('div', {}, [r.slot()]);
  },
});
`;

const ANATOMY_WHERE_IN_SOURCE = `import { definePrototype, createAnatomyFamily } from '@proto.ui/core/authoring';
const family = createAnatomyFamily('where-in-probe-family', {
  roles: {
    root: {},
    item: { states: { label: 'string' } },
  },
});
const Item = definePrototype({
  name: 'where-in-probe-item',
  setup(def) {
    def.anatomy.claim(family, { role: 'item' });
    const label = def.state.define('label', { initialize: () => 'a' });
    def.expose.state('label', label);
    return (view) => view.el('div');
  },
});
export default definePrototype({
  name: 'where-in-probe',
  setup(def) {
    def.anatomy.claim(family, { role: 'root' });
    const count = def.state.define('count', { initialize: () => 0 });
    const mark = def.action('mark', (run): void => {
      const matched = run.anatomy.order
        .partsOf(family, 'item')
        .whereIn('label', ['a', 'b']);
      run.set(count, matched.length);
    });
    def.expose.state('count', count);
    def.expose.action('mark', mark);
    return (view) =>
      view.el('div', {}, [view.child(Item, { key: 'item', props: {} })]);
  },
});
`;

test('list operations lower to typed capOps and compile cleanly across all 6 formal targets', () => {
  const ir = produce(LIST_OPERATIONS_SOURCE, 'PortableListOps');
  assert.doesNotThrow(() => validateComponent(ir));
  const serialized = JSON.stringify(ir);
  for (const op of ['copy', 'contains', 'unique', 'without', 'append', 'take']) {
    assert.match(serialized, new RegExp(`"kind":"capOp","cap":"list","op":"${op}"`));
  }
  for (const [target, emit] of Object.entries(ALL_EMITTERS)) {
    const code = emit(ir);
    assert.ok(code.length > 0, `${target} emitted non-empty output`);
    if (target in WEB_EMITTERS) {
      typecheckNativeModule(code, target);
      assert.match(code, /\.\.\./, `${target} emits list.copy`);
      assert.match(code, /\.includes\(/, `${target} emits list.contains`);
      assert.match(code, /Array\.from\(new Set\(/, `${target} emits list.unique`);
      assert.match(code, /\.filter\(/, `${target} emits list.without`);
      assert.match(code, /\.\.\./, `${target} emits list.append`);
      assert.match(code, /\.slice\(/, `${target} emits list.take`);
      assert.match(code, /Math\.trunc\(/, `${target} list.take truncates positive counts`);
    } else if (target === 'flutter') {
      assert.match(code, /protoListCopy/, 'flutter emits protoListCopy');
      assert.match(code, /protoListUnique/, 'flutter emits protoListUnique');
      assert.match(code, /protoListWithout/, 'flutter emits protoListWithout');
      assert.match(code, /protoListAppend/, 'flutter emits protoListAppend');
      assert.match(code, /protoListTake/, 'flutter emits protoListTake');
    } else if (target === 'gpui') {
      assert.match(code, /p::list_copy/, 'gpui emits p::list_copy');
      assert.match(code, /p::list_contains/, 'gpui emits p::list_contains');
      assert.match(code, /p::list_unique/, 'gpui emits p::list_unique');
      assert.match(code, /p::list_without/, 'gpui emits p::list_without');
      assert.match(code, /p::list_append/, 'gpui emits p::list_append');
      assert.match(code, /p::list_take/, 'gpui emits p::list_take');
    }
  }
});

test('list operations by position report the same text on every Web target', async (t) => {
  const result = listPosition();
  assert.equal(result.status, 'produced', JSON.stringify(result.diagnostics));
  for (const [target, emit] of Object.entries(WEB_EMITTERS))
    await t.test(target, async () => {
      const code = emit(result.component);
      typecheckNativeModule(code, target);
      const mounted = await mountCompiled(target, code, 'ListPosition', { zero: 0 });
      for (const [props, expected] of listPositionCases) {
        await mounted.setProps(props);
        assert.equal(mounted.rootEl().textContent, expected, JSON.stringify(props));
      }
      await mounted.dispose();
    });
});

test('a value of every kind a form can hold reports the same text on every Web target', async (t) => {
  const result = plainValue();
  assert.equal(result.status, 'produced', JSON.stringify(result.diagnostics));
  for (const [target, emit] of Object.entries(WEB_EMITTERS))
    await t.test(target, async () => {
      const code = emit(result.component);
      typecheckNativeModule(code, target);
      const mounted = await mountCompiled(target, code, 'PlainValue', { zero: 0 });
      for (const [props, expected] of plainValueCases) {
        await mounted.setProps(props);
        assert.equal(mounted.rootEl().textContent, expected, JSON.stringify(props));
      }
      await mounted.dispose();
    });
});

test('a number is written and read in a format alike on every Web target', async (t) => {
  const component = numberWords();
  for (const [target, emit] of Object.entries(WEB_EMITTERS))
    await t.test(target, async () => {
      const code = emit(component);
      typecheckNativeModule(code, target);
      const mounted = await mountCompiled(target, code, 'NumberWords', {});
      for (const [props, expected] of numberWordsCases) {
        await mounted.setProps(props);
        assert.equal(mounted.rootEl().textContent, expected, JSON.stringify(props));
      }
      await mounted.dispose();
    });
});

test('anatomy whereIn lowers to typed capOps across all 6 formal targets', () => {
  const ir = produce(ANATOMY_WHERE_IN_SOURCE, 'PortableWhereIn');
  assert.doesNotThrow(() => validateComponent(ir));
  assert.match(JSON.stringify(ir), /"kind":"capOp","cap":"anatomy","op":"whereIn"/);
  for (const [target, emit] of Object.entries(ALL_EMITTERS)) {
    const code = emit(ir);
    assert.ok(code.length > 0, `${target} emitted non-empty output`);
    if (target in WEB_EMITTERS) {
      typecheckNativeModule(code, target);
      assert.match(code, /filterPartsInState/, `${target} emits filterPartsInState`);
    } else if (target === 'flutter') {
      assert.match(code, /protoPartsWhereIn/, 'flutter emits protoPartsWhereIn');
    } else if (target === 'gpui') {
      assert.match(code, /p::list_contains/, 'gpui emits p::list_contains for whereIn');
      assert.match(code, /an::matching/, 'gpui emits an::matching for whereIn');
    }
  }
});

test('Web list.take, list.without, and list.append match portable list semantics and evaluate operands once', () => {
  const unused = () => {
    throw new Error('unused lowering operation');
  };
  const loweringOps = {
    reference: (expr) => identifier(expr.id),
    invoke: (fn, args) => call(identifier(fn), args),
    equal: unused,
    tagged: unused,
  };
  const probeCall = (fn) => ({ kind: 'call', fn, args: [] });
  const compileRunner = (op, args) => {
    const expression = printExpression(
      lowerExpression({ kind: 'capOp', cap: 'list', op, args }, loweringOps)
    );
    return loadGenerated(
      `export function run(probeValues: () => readonly string[], probeCount: () => number, probeItem: () => string) { return ${expression}; }`
    ).run;
  };

  const takeRun = compileRunner('take', [probeCall('probeValues'), probeCall('probeCount')]);
  const values = ['', 'a', 'b', 'a', 'c'];
  const counts = [-1, 0, 2.7, NaN, Infinity];
  const expectedByCount = [[], [], ['', 'a'], [], values];
  counts.forEach((count, index) => {
    let valuesCalls = 0;
    let countCalls = 0;
    const result = takeRun(
      () => {
        valuesCalls += 1;
        return values;
      },
      () => {
        countCalls += 1;
        return count;
      },
      () => ''
    );
    assert.deepEqual(
      result,
      list.take(values, count),
      `take(${String(count)}) matches core list.take`
    );
    assert.deepEqual(result, expectedByCount[index], `take(${String(count)}) expected prefix`);
    assert.equal(valuesCalls, 1, `take(${String(count)}) evaluates values once`);
    assert.equal(countCalls, 1, `take(${String(count)}) evaluates count once`);
  });

  const withoutRun = compileRunner('without', [probeCall('probeValues'), probeCall('probeItem')]);
  const order = [];
  let itemCalls = 0;
  const withoutResult = withoutRun(
    () => {
      order.push('values');
      return values;
    },
    () => 0,
    () => {
      order.push('item');
      itemCalls += 1;
      return 'a';
    }
  );
  assert.deepEqual(withoutResult, list.without(values, 'a'));
  assert.deepEqual(withoutResult, ['', 'b', 'c']);
  assert.equal(itemCalls, 1, 'list.without evaluates the item operand exactly once');
  assert.deepEqual(
    order,
    ['values', 'item'],
    'list.without evaluates values then item left-to-right'
  );

  const appendRun = compileRunner('append', [probeCall('probeValues'), probeCall('probeItem')]);
  const appendOrder = [];
  let appendItemCalls = 0;
  const appendResult = appendRun(
    () => {
      appendOrder.push('values');
      return values;
    },
    () => 0,
    () => {
      appendOrder.push('item');
      appendItemCalls += 1;
      return 'a';
    }
  );
  assert.deepEqual(appendResult, list.append(values, 'a'));
  assert.deepEqual(appendResult, ['', 'a', 'b', 'a', 'c', 'a']);
  assert.equal(appendItemCalls, 1, 'list.append evaluates the item operand exactly once');
  assert.deepEqual(
    appendOrder,
    ['values', 'item'],
    'list.append evaluates values then item left-to-right'
  );
});
