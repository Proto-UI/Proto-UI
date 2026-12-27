import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import path from 'node:path';
import test from 'node:test';
import { Window } from 'happy-dom';
import { AUTHORING_DECLARATIONS, createProtoProgram } from '../src/frontend.ts';
import { produceComponentIR } from '../src/producer.ts';
import { validateComponent } from '../src/targets/validate.ts';
import { emitReact } from '../src/targets/react.ts';
import { emitVue2 } from '../src/targets/vue2.ts';
import { emitVue3 } from '../src/targets/vue3.ts';
import { emitWebComponents } from '../src/targets/web-components.ts';
import { emitGpui } from '../src/targets/gpui.ts';
import { emitFlutter } from '../src/targets/flutter.ts';
import { typecheckNativeModule } from './fixtures/typecheck-native.mjs';
import { loadGenerated as loadReactModule } from './fixtures/load-generated.mjs';

const require = createRequire(import.meta.url);
const repoRoot = path.resolve(import.meta.dirname, '../../..');
const { HostValueError } = require('@proto.ui/compiler/support/values');

function produce(source, publicName, { expectProduced = true } = {}) {
  const entry = path.join(import.meta.dirname, `__fr3_${publicName}.proto.ts`);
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

const SLIDER_SOURCE = `
  import { definePrototype } from '@proto.ui/core/authoring';
  export default definePrototype({ rootSurface: { resolution: { kind: 'host' }, layout: { kind: 'neutral' } },
    name: 'fr3-slider',
    setup(def) {
      const props = def.props.define({
        initial: { type: 'number', default: 50, constraints: { min: 0, max: 100, step: 5 } },
      });
      const value = def.state.define<number>('value', {
        initialize: (read) => read.get(props.initial),
        constraints: { min: 0, max: 100, step: 5 },
      });
      const companion = def.state.define<number>('companion', { initialize: () => 0 });
      const hits = def.state.define<number>('hits', { initialize: () => 0 });
      const changed = def.expose.event<number>('changed');
      def.observe(
        value,
        def.action('onValue', (run) => {
          run.set(hits, run.get(hits) + 1);
        })
      );
      def.expose.state('value', value);
      def.expose.state('companion', companion);
      def.expose.state('hits', hits);
      def.expose.action(
        'setValue',
        def.action<[number], void>('setValue', (run, next) => {
          run.set(companion, run.get(companion) + 1);
          run.emit(changed, next);
          run.set(value, next);
        })
      );
      return (r) => r.el('div', {}, ['Slider']);
    },
  });
`;

const NUMBER_FIELD_SOURCE = `
  import { definePrototype } from '@proto.ui/core/authoring';
  export default definePrototype({ rootSurface: { resolution: { kind: 'host' }, layout: { kind: 'neutral' } },
    name: 'fr3-number-field',
    setup(def) {
      const props = def.props.define({
        value: {
          type: 'number',
          optional: true,
          controlMode: 'dynamic',
          constraints: { integer: true, min: -10, max: 10, step: 2 },
        },
      });
      const local = def.state.define<number>('local', {
        initialize: (read) => {
          const incoming = read.get(props.value);
          return incoming.kind === 'present' ? incoming.value : 0;
        },
        constraints: { integer: true, min: -10, max: 10, step: 2 },
      });
      const onChange = def.expose.event<number>('valueChange');
      def.expose.controlled(props.value, onChange, local);
      const current = def.derive<number>('current', (read) => {
        const incoming = read.get(props.value);
        return incoming.kind === 'present' ? incoming.value : read.get(local);
      });
      def.expose.state('current', current);
      def.expose.action(
        'stepBy',
        def.action<[number], void>('stepBy', (run, delta) => {
          const next = run.get(current) + delta;
          run.set(local, next);
          run.emit(onChange, next);
        })
      );
      return (r) => r.el('div', {}, ['Field']);
    },
  });
`;

const METER_SOURCE = `
  import { definePrototype } from '@proto.ui/core/authoring';
  export default definePrototype({ rootSurface: { resolution: { kind: 'host' }, layout: { kind: 'neutral' } },
    name: 'fr3-meter',
    setup(def) {
      const props = def.props.define({
        value: { type: 'number', default: 50, constraints: { min: 0, max: 100 } },
      });
      def.expose.state('value', props.value);
      return (r) => r.el('div', {}, ['Meter']);
    },
  });
`;

const RANGE_SLIDER_SOURCE = `
  import { definePrototype } from '@proto.ui/core/authoring';
  export default definePrototype({ rootSurface: { resolution: { kind: 'host' }, layout: { kind: 'neutral' } },
    name: 'fr3-range-slider',
    setup(def) {
      const props = def.props.define({
        thumbs: {
          type: 'number-list',
          default: [20, 80],
          constraints: {
            min: 0,
            max: 100,
            step: 5,
            sorted: 'asc',
            unique: true,
            minLength: 2,
            maxLength: 4,
          },
        },
      });
      const values = def.state.define<readonly number[]>('values', {
        initialize: (read) => read.get(props.thumbs),
        constraints: {
          min: 0,
          max: 100,
          step: 5,
          sorted: 'asc',
          unique: true,
          minLength: 2,
          maxLength: 4,
        },
      });
      const companion = def.state.define<number>('companion', { initialize: () => 0 });
      def.expose.state('values', values);
      def.expose.state('companion', companion);
      def.expose.action(
        'setValues',
        def.action<[readonly number[]], void>('setValues', (run, next) => {
          run.set(companion, run.get(companion) + 1);
          run.set(values, next);
        })
      );
      return (r) => r.el('div', {}, ['Range']);
    },
  });
`;

test('FR-3 positive: Slider, NumberField, Meter, and RangeSlider emit and typecheck cleanly across all 4 Web targets', () => {
  const irs = {
    Slider: produce(SLIDER_SOURCE, 'Slider'),
    NumberField: produce(NUMBER_FIELD_SOURCE, 'NumberField'),
    Meter: produce(METER_SOURCE, 'Meter'),
    RangeSlider: produce(RANGE_SLIDER_SOURCE, 'RangeSlider'),
  };

  for (const [target, emit] of [
    ['react', emitReact],
    ['vue3', emitVue3],
    ['vue2', emitVue2],
    ['web-components', emitWebComponents],
  ]) {
    const modules = Object.values(irs).map((ir) => emit(ir));
    typecheckNativeModule(modules, target);
  }
});

test('FR-3 runtime parity: compiled React components enforce atomic rollback, controlled write-back, and HostValueError on invalid inputs', async (t) => {
  const sliderIr = produce(SLIDER_SOURCE, 'Slider');
  const numberFieldIr = produce(NUMBER_FIELD_SOURCE, 'NumberField');
  const rangeIr = produce(RANGE_SLIDER_SOURCE, 'RangeSlider');

  const { Slider } = loadReactModule(emitReact(sliderIr));
  const { NumberField } = loadReactModule(emitReact(numberFieldIr));
  const { RangeSlider } = loadReactModule(emitReact(rangeIr));

  const React = require('react');
  const { createElement } = React;
  const { renderToStaticMarkup } = require('react-dom/server');

  // Invalid host props throw HostValueError on initial SSR.
  for (const badInitial of [Number.NaN, Number.POSITIVE_INFINITY, -5, 105, 12]) {
    assert.throws(
      () => renderToStaticMarkup(createElement(Slider, { initial: badInitial })),
      (error) => error instanceof HostValueError && error.code === 'invalid-host-value'
    );
  }
  for (const badThumbs of [
    [80, 20],
    [20, 20],
    [50],
    [10, 20, 30, 40, 50],
    [10, 12],
    [10, Number.NaN],
  ]) {
    assert.throws(
      () => renderToStaticMarkup(createElement(RangeSlider, { thumbs: badThumbs })),
      (error) => error instanceof HostValueError && error.code === 'invalid-host-value'
    );
  }

  // Mount live React instances inside happy-dom to test atomic action rollback & controlled write-back.
  const win = new Window({ url: 'http://localhost/' });
  const names = ['window', 'document', 'HTMLElement', 'Element', 'Node', 'navigator'];
  const previous = new Map(
    names.map((name) => [name, Object.getOwnPropertyDescriptor(globalThis, name)])
  );
  const previousAct = Object.getOwnPropertyDescriptor(globalThis, 'IS_REACT_ACT_ENVIRONMENT');
  for (const name of names) {
    Object.defineProperty(globalThis, name, {
      configurable: true,
      value: name === 'window' ? win : win[name],
    });
  }
  Object.defineProperty(globalThis, 'IS_REACT_ACT_ENVIRONMENT', {
    configurable: true,
    value: true,
  });
  t.after(async () => {
    await win.happyDOM.close();
    for (const [name, descriptor] of previous) {
      if (descriptor) Object.defineProperty(globalThis, name, descriptor);
      else delete globalThis[name];
    }
    if (previousAct) Object.defineProperty(globalThis, 'IS_REACT_ACT_ENVIRONMENT', previousAct);
    else delete globalThis.IS_REACT_ACT_ENVIRONMENT;
  });

  const { createRoot } = require('react-dom/client');

  // 1. Slider atomic rollback (companion + events + observers remain untouched on rejected write)
  const sliderHost = win.document.createElement('div');
  win.document.body.appendChild(sliderHost);
  const sliderRoot = createRoot(sliderHost);
  const sliderRef = { current: null };
  const sliderEvents = [];
  try {
    await React.act(() =>
      sliderRoot.render(
        createElement(Slider, {
          ref: sliderRef,
          onChanged: (v) => sliderEvents.push(v),
        })
      )
    );
    assert.equal(sliderRef.current.value, 50);

    await React.act(() => sliderRef.current.setValue(0));
    assert.equal(sliderRef.current.value, 0);
    assert.equal(sliderRef.current.companion, 1);
    assert.equal(sliderRef.current.hits, 1);
    assert.deepEqual(sliderEvents, [0]);

    for (const bad of [Number.NaN, Number.POSITIVE_INFINITY, -5, 105, 12]) {
      assert.throws(() => sliderRef.current.setValue(bad), RangeError);
    }
    assert.equal(sliderRef.current.value, 0);
    assert.equal(sliderRef.current.companion, 1);
    assert.equal(sliderRef.current.hits, 1);
    assert.deepEqual(sliderEvents, [0]);
  } finally {
    await React.act(() => sliderRoot.unmount());
  }

  // 2. NumberField controlled prop write-back + atomic rejection
  const nfHost = win.document.createElement('div');
  win.document.body.appendChild(nfHost);
  const nfRoot = createRoot(nfHost);
  const nfRef = { current: null };
  const nfEvents = [];
  try {
    await React.act(() =>
      nfRoot.render(
        createElement(NumberField, {
          value: 4,
          ref: nfRef,
          onValueChange: (v) => nfEvents.push(v),
        })
      )
    );
    assert.equal(nfRef.current.current, 4);

    // Valid controlled update to 6, then withdraw control -> retains 6 locally.
    await React.act(() =>
      nfRoot.render(
        createElement(NumberField, {
          value: 6,
          ref: nfRef,
          onValueChange: (v) => nfEvents.push(v),
        })
      )
    );
    assert.equal(nfRef.current.current, 6);
    await React.act(() =>
      nfRoot.render(
        createElement(NumberField, {
          ref: nfRef,
          onValueChange: (v) => nfEvents.push(v),
        })
      )
    );
    assert.equal(nfRef.current.current, 6);

    // Invalid stepBy(1) (7 violates step 2) rejects atomically without emitting.
    assert.throws(() => nfRef.current.stepBy(1), RangeError);
    assert.equal(nfRef.current.current, 6);
    assert.deepEqual(nfEvents, []);

    // Valid stepBy(2) commits 8 and emits.
    await React.act(() => nfRef.current.stepBy(2));
    assert.equal(nfRef.current.current, 8);
    assert.deepEqual(nfEvents, [8]);
  } finally {
    await React.act(() => nfRoot.unmount());
  }

  // 3. RangeSlider atomic multi-field rollback on unsorted/duplicate/length/bounds violations
  const rangeHost = win.document.createElement('div');
  win.document.body.appendChild(rangeHost);
  const rangeRoot = createRoot(rangeHost);
  const rangeRef = { current: null };
  try {
    await React.act(() => rangeRoot.render(createElement(RangeSlider, { ref: rangeRef })));
    assert.deepEqual(rangeRef.current.values, [20, 80]);

    await React.act(() => rangeRef.current.setValues([10, 50, 90]));
    assert.deepEqual(rangeRef.current.values, [10, 50, 90]);
    assert.equal(rangeRef.current.companion, 1);

    for (const bad of [
      [90, 10],
      [20, 20],
      [50],
      [10, 20, 30, 40, 50],
      [10, 12],
      [10, Number.NaN],
    ]) {
      assert.throws(() => rangeRef.current.setValues(bad), RangeError);
    }
    assert.deepEqual(rangeRef.current.values, [10, 50, 90]);
    assert.equal(rangeRef.current.companion, 1);
  } finally {
    await React.act(() => rangeRoot.unmount());
  }
});

test('FR-3 non-web targets: GPUI Rust and Flutter Dart emit atomic constraint guards for number and number-list', () => {
  const sliderIr = produce(SLIDER_SOURCE, 'GpuiSlider');
  const rangeIr = produce(RANGE_SLIDER_SOURCE, 'GpuiRangeSlider');

  const gpuiSlider = emitGpui(sliderIr);
  assert.match(gpuiSlider, /is_finite/);
  assert.match(gpuiSlider, /constraint-violation/);

  const gpuiRange = emitGpui(rangeIr);
  assert.match(gpuiRange, /Vec<f64>/);
  assert.match(gpuiRange, /constraint-violation/);

  const flutterSlider = emitFlutter(sliderIr);
  assert.match(flutterSlider, /isFinite/);
  assert.match(flutterSlider, /constraint-violation/);

  const flutterRange = emitFlutter(rangeIr);
  assert.match(flutterRange, /List<double>/);
  assert.match(flutterRange, /constraint-violation/);
});

test('FR-3 negative: producer and IR validation reject invalid constraint specs, closures, and invalid defaults', () => {
  const negativeCases = [
    [
      'min > max on state',
      `def.state.define<number>('v', { initialize: () => 5, constraints: { min: 10, max: 5 } });`,
    ],
    [
      'step <= 0 on state',
      `def.state.define<number>('v', { initialize: () => 0, constraints: { step: 0 } });`,
    ],
    [
      'stepBase without step',
      `def.state.define<number>('v', { initialize: () => 0, constraints: { stepBase: 1 } });`,
    ],
    [
      'non-finite min',
      `def.state.define<number>('v', { initialize: () => 0, constraints: { min: Number.NaN } });`,
    ],
    [
      'minLength > maxLength',
      `def.state.define<readonly number[]>('v', { initialize: () => [1, 2], constraints: { minLength: 4, maxLength: 2 } });`,
    ],
    [
      'function predicate inside constraints (no mutable capture)',
      `let captured = 0;
       def.state.define<number>('v', { initialize: () => 0, constraints: { validate: () => captured > 0 } as any });`,
    ],
    [
      'constraints on boolean state',
      `def.state.define<boolean>('b', { initialize: () => false, constraints: { min: 0 } as any });`,
    ],
    [
      'invalid prop default violating step',
      `def.props.define({ v: { type: 'number', default: 12, constraints: { min: 0, max: 100, step: 5 } } });`,
    ],
    [
      'invalid number-list prop default violating sorted',
      `def.props.define({ v: { type: 'number-list', default: [80, 20], constraints: { sorted: 'asc' } } });`,
    ],
    [
      'constraints on string prop',
      `def.props.define({ s: { type: 'string', default: 'a', constraints: { min: 0 } as any } });`,
    ],
  ];

  for (const [label, body] of negativeCases) {
    const result = produce(
      `
      import { definePrototype } from '@proto.ui/core/authoring';
      export default definePrototype({ rootSurface: { resolution: { kind: 'host' }, layout: { kind: 'neutral' } },
        name: 'fr3-negative',
        setup(def) {
          ${body}
          return (r) => r.el('div');
        },
      });
    `,
      `Neg_${label.replace(/\W+/g, '_')}`,
      { expectProduced: false }
    );
    assert.equal(result.status, 'unavailable', `expected rejection for: ${label}`);
    assert.ok(result.diagnostics.length > 0, `expected diagnostic for: ${label}`);
  }

  // Direct-IR negative test: invalid min > max fails closed in validateComponent.
  const validIr = produce(SLIDER_SOURCE, 'BadIrSlider');
  const badIr = structuredClone(validIr);
  badIr.fields[0].constraints = { min: 100, max: 10 };
  assert.throws(
    () => validateComponent(badIr),
    (error) => error.code === 'ir-shape' && error.category === 'invalid-ir'
  );
});
