import { describe, expect, it } from 'vitest';
import {
  bindAuthoring,
  definePrototype,
  InputRejection,
  type NumberConstraints,
  type NumberListConstraints,
} from '../src/authoring';
import type { DefHandle, RunHandle } from '../src/handles';
import type { PropsBaseType } from '@proto.ui/types';

function mountPrototype(
  proto: ReturnType<typeof definePrototype>,
  initialProps: Record<string, unknown> = {}
) {
  const exposed = new Map<string, unknown>();
  const emitted: Array<{ name: string; payload: unknown }> = [];
  const createdCbs: Array<(run: RunHandle<PropsBaseType>) => void> = [];
  const rawWatchers: Array<
    (run: RunHandle<PropsBaseType>, raw: Readonly<Record<string, unknown>>) => void
  > = [];
  const rejections: InputRejection[] = [];
  let rawProps = { ...initialProps };
  let updateCount = 0;

  const def = {
    props: {
      define() {},
      watchRawAll: (
        cb: (run: RunHandle<PropsBaseType>, raw: Readonly<Record<string, unknown>>) => void
      ) => rawWatchers.push(cb),
    },
    expose: {
      method: (name: string, fn: unknown) => exposed.set(name, fn),
      value: (name: string, value: unknown) => exposed.set(name, value),
      event() {},
    },
    lifecycle: {
      onCreated: (cb: (run: RunHandle<PropsBaseType>) => void) => createdCbs.push(cb),
      onUnmounted() {},
      onBeforeDispose() {},
    },
    event: {
      on() {},
      onGlobal() {},
    },
    context: {
      provide() {},
      trySubscribeAncestor() {},
    },
    rule() {},
  } as unknown as DefHandle<PropsBaseType>;

  const run = {
    props: {
      getRaw: () => rawProps,
    },
    expose: {
      emit: (name: string, payload: unknown) => emitted.push({ name, payload }),
    },
    context: {
      read() {
        return {};
      },
      update() {},
    },
    update() {
      updateCount++;
    },
  } as unknown as RunHandle<PropsBaseType>;

  const bound = bindAuthoring(proto, {
    target: 'react',
    onInputRejection: (error) => rejections.push(error),
  });
  bound.setup(def);
  for (const cb of createdCbs) cb(run);

  return {
    exposed,
    emitted,
    rejections,
    get updateCount() {
      return updateCount;
    },
    setProps(next: Record<string, unknown>) {
      rawProps = { ...next };
      for (const cb of rawWatchers) cb(run, rawProps);
    },
    read(name: string) {
      return (exposed.get(name) as { get(): unknown }).get();
    },
    call<T = unknown>(name: string, ...args: unknown[]): T {
      return (exposed.get(name) as (...a: unknown[]) => T)(...args);
    },
  };
}

describe('FR-3: constrained numeric and collection values in @proto.ui/core/authoring', () => {
  it('enforces Slider boundaries, decimal/anchored step alignment, and atomic rollback with zero observer notifications', () => {
    const sliderConstraints: NumberConstraints = { min: 0, max: 100, step: 5 };
    const decimalConstraints: NumberConstraints = { min: 0, max: 1, step: 0.1 };
    const anchoredConstraints: NumberConstraints = { min: 1, max: 9, step: 2, stepBase: 1 };

    const proto = definePrototype({
      rootSurface: { resolution: { kind: 'host' }, layout: { kind: 'neutral' } },
      name: 'fr3-slider',
      setup(def) {
        const value = def.state.define<number>('value', {
          initialize: () => 50,
          constraints: sliderConstraints,
        });
        const decimal = def.state.define<number>('decimal', {
          initialize: () => 0.1,
          constraints: decimalConstraints,
        });
        const anchored = def.state.define<number>('anchored', {
          initialize: () => 3,
          constraints: anchoredConstraints,
        });
        const companion = def.state.define<number>('companion', { initialize: () => 0 });
        const observerHits = def.state.define<number>('observerHits', { initialize: () => 0 });
        const changed = def.expose.event<number>('changed');

        def.observe(
          value,
          def.action('onValue', (run) => {
            run.set(observerHits, run.get(observerHits) + 1);
          })
        );

        def.expose.state('value', value);
        def.expose.state('decimal', decimal);
        def.expose.state('anchored', anchored);
        def.expose.state('companion', companion);
        def.expose.state('observerHits', observerHits);

        def.expose.action(
          'setValue',
          def.action<[number], void>('setValue', (run, next) => {
            run.set(companion, run.get(companion) + 1);
            run.emit(changed, next);
            run.set(value, next);
          })
        );
        def.expose.action(
          'setDecimal',
          def.action<[number], void>('setDecimal', (run, next) => {
            run.set(decimal, next);
          })
        );
        def.expose.action(
          'setAnchored',
          def.action<[number], void>('setAnchored', (run, next) => {
            run.set(anchored, next);
          })
        );
        return (r) => null;
      },
    });

    const view = mountPrototype(proto);
    expect(view.read('value')).toBe(50);

    // Valid boundaries & decimal / anchored step alignment succeed.
    view.call('setValue', 0);
    expect(view.read('value')).toBe(0);
    expect(view.read('companion')).toBe(1);
    expect(view.read('observerHits')).toBe(1);
    expect(view.emitted.length).toBe(1);

    view.call('setValue', 100);
    expect(view.read('value')).toBe(100);
    expect(view.read('observerHits')).toBe(2);

    // IEEE-754 decimal step: 0.3 aligns to step 0.1 from 0; 0.35 does not.
    view.call('setDecimal', 0.3);
    expect(view.read('decimal')).toBe(0.3);
    expect(() => view.call('setDecimal', 0.35)).toThrow(/align to step/);
    expect(view.read('decimal')).toBe(0.3);

    // Anchored stepBase: 1, 3, 5, 7, 9 valid; 4 invalid.
    view.call('setAnchored', 5);
    expect(view.read('anchored')).toBe(5);
    expect(() => view.call('setAnchored', 4)).toThrow(/align to step/);
    expect(view.read('anchored')).toBe(5);

    // Invalid writes reject atomically: companion, value, observers, and events remain untouched.
    const updatesBefore = view.updateCount;
    const emittedBefore = view.emitted.length;
    for (const bad of [
      Number.NaN,
      Number.POSITIVE_INFINITY,
      Number.NEGATIVE_INFINITY,
      -5,
      105,
      12,
    ]) {
      expect(() => view.call('setValue', bad)).toThrow(RangeError);
    }
    expect(view.read('value')).toBe(100);
    expect(view.read('companion')).toBe(2);
    expect(view.read('observerHits')).toBe(2);
    expect(view.emitted.length).toBe(emittedBefore);
    expect(view.updateCount).toBe(updatesBefore);
  });

  it('enforces NumberField integer/step constraints and controlled prop write-back boundaries', () => {
    const proto = definePrototype({
      rootSurface: { resolution: { kind: 'host' }, layout: { kind: 'neutral' } },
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
        return (r) => null;
      },
    });

    const view = mountPrototype(proto, { value: 4 });
    expect(view.read('current')).toBe(4);

    // Invalid controlled prop updates are atomically rejected and retain last valid value.
    view.setProps({ value: 5 }); // step misaligned
    view.setProps({ value: 4.5 }); // non-integer
    view.setProps({ value: 20 }); // out of range
    view.setProps({ value: Number.NaN }); // non-finite
    expect(view.rejections.length).toBe(4);
    expect(view.read('current')).toBe(4);

    // Valid controlled update advances value; withdrawing control retains 6 in local state.
    view.setProps({ value: 6 });
    expect(view.read('current')).toBe(6);
    view.setProps({});
    expect(view.read('current')).toBe(6);

    // Local invalid step rejects atomically without emitting valueChange.
    expect(() => view.call('stepBy', 1)).toThrow(RangeError);
    expect(view.read('current')).toBe(6);
    expect(view.emitted.length).toBe(0);

    // Valid local step commits and emits.
    view.call('stepBy', 2);
    expect(view.read('current')).toBe(8);
    expect(view.emitted).toEqual([{ name: 'valueChange', payload: 8 }]);
  });

  it('enforces RangeSlider multi-value sorting, uniqueness, length, and element constraints atomically', () => {
    const ascConstraints: NumberListConstraints = {
      min: 0,
      max: 100,
      step: 5,
      sorted: 'asc',
      unique: true,
      minLength: 2,
      maxLength: 4,
    };
    const descConstraints: NumberListConstraints = {
      sorted: 'desc',
      unique: true,
    };

    const proto = definePrototype({
      rootSurface: { resolution: { kind: 'host' }, layout: { kind: 'neutral' } },
      name: 'fr3-range-slider',
      setup(def) {
        const props = def.props.define({
          thumbs: {
            type: 'number-list',
            default: [20, 80],
            constraints: ascConstraints,
          },
        });
        const values = def.state.define<readonly number[]>('values', {
          initialize: (read) => read.get(props.thumbs),
          constraints: ascConstraints,
        });
        const desc = def.state.define<readonly number[]>('desc', {
          initialize: () => [10, 5, 0],
          constraints: descConstraints,
        });
        const hits = def.state.define<number>('hits', { initialize: () => 0 });
        def.observe(
          values,
          def.action('onValues', (run) => {
            run.set(hits, run.get(hits) + 1);
          })
        );
        def.expose.state('values', values);
        def.expose.state('desc', desc);
        def.expose.state('hits', hits);
        def.expose.action(
          'setValues',
          def.action<[readonly number[]], void>('setValues', (run, next) => {
            run.set(values, next);
          })
        );
        def.expose.action(
          'setDesc',
          def.action<[readonly number[]], void>('setDesc', (run, next) => {
            run.set(desc, next);
          })
        );
        return (r) => null;
      },
    });

    const view = mountPrototype(proto);
    expect(view.read('values')).toEqual([20, 80]);

    // Valid ascending unique 3-thumb update.
    view.call('setValues', [10, 50, 90]);
    expect(view.read('values')).toEqual([10, 50, 90]);
    expect(view.read('hits')).toBe(1);

    // Invalid updates reject atomically with zero observer notifications.
    const invalidLists: readonly (readonly number[])[] = [
      [90, 10], // unsorted ascending
      [20, 20], // duplicate
      [50], // below minLength
      [10, 20, 30, 40, 50], // above maxLength
      [10, 105], // out of bounds
      [10, 12], // step misaligned
      [10, Number.NaN], // non-finite
    ];
    for (const bad of invalidLists) {
      expect(() => view.call('setValues', bad)).toThrow(RangeError);
    }
    expect(view.read('values')).toEqual([10, 50, 90]);
    expect(view.read('hits')).toBe(1);

    // Descending & -0/+0 duplicate rejection.
    expect(() => view.call('setDesc', [1, 2])).toThrow(/sorted descending/);
    expect(() => view.call('setDesc', [0, -0])).toThrow(/unique/);
    view.call('setDesc', [20, 10, -5]);
    expect(view.read('desc')).toEqual([20, 10, -5]);

    // Invalid prop updates rejected atomically too.
    view.setProps({ thumbs: [80, 20] });
    expect(view.rejections.length).toBe(1);
    expect(view.rejections[0]).toBeInstanceOf(InputRejection);
  });

  it('rejects invalid static constraint specs, function/closure predicates, and non-numeric targets at setup', () => {
    const badStateSpecs: readonly [string, Record<string, unknown>, RegExp][] = [
      ['min > max', { min: 10, max: 5 }, /min cannot exceed max/],
      ['step <= 0', { step: 0 }, /positive finite number/],
      ['negative step', { step: -2 }, /positive finite number/],
      ['non-finite min', { min: Number.NaN }, /finite number/],
      ['stepBase without step', { stepBase: 1 }, /stepBase requires step/],
      [
        'minLength > maxLength',
        { minLength: 4, maxLength: 2 },
        /minLength cannot exceed maxLength/,
      ],
      ['invalid sorted', { sorted: 'random' }, /sorted must be 'asc' or 'desc'/],
      ['function predicate', { validate: () => true }, /cannot be a function or closure/],
      ['closure on known key', { min: () => 0 }, /cannot be a function or closure/],
    ];

    for (const [_label, badSpec, pattern] of badStateSpecs) {
      const proto = definePrototype({
        rootSurface: { resolution: { kind: 'host' }, layout: { kind: 'neutral' } },
        name: 'bad-state-spec',
        setup(def) {
          def.state.define<number>('v', {
            initialize: () => 0,
            constraints: badSpec as any,
          });
          return (r) => null;
        },
      });
      expect(() => mountPrototype(proto)).toThrow(pattern);
    }

    // Invalid default violating prop constraints rejects at setup.
    const badDefaultProto = definePrototype({
      rootSurface: { resolution: { kind: 'host' }, layout: { kind: 'neutral' } },
      name: 'bad-default',
      setup(def) {
        def.props.define({
          value: { type: 'number', default: 12, constraints: { min: 0, max: 100, step: 5 } },
        });
        return (r) => null;
      },
    });
    expect(() => mountPrototype(badDefaultProto)).toThrow(/align to step/);

    // Constraints on boolean prop reject at setup.
    const badPropTypeProto = definePrototype({
      rootSurface: { resolution: { kind: 'host' }, layout: { kind: 'neutral' } },
      name: 'bad-prop-type',
      setup(def) {
        def.props.define({
          flag: { type: 'boolean', default: false, constraints: { min: 0 } } as any,
        });
        return (r) => null;
      },
    });
    expect(() => mountPrototype(badPropTypeProto)).toThrow(/only supported on number/);
  });
});
