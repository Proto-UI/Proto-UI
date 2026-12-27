import { describe, expect, it } from 'vitest';
import {
  asAccessible,
  asControlLabel,
  definePrototype,
  type AccessibleOrientationValue,
  type AccessibleRoleValue,
} from '../src/authoring';
import { enterActiveAsHookContext, exitActiveAsHookContext } from '../src/internal';
import type { DefHandle, RunHandle } from '../src/handles';
import type { PropsBaseType } from '@proto.ui/types';

function mountAuthoring(
  proto: ReturnType<typeof definePrototype>,
  initialProps: Record<string, unknown> = {}
) {
  const a11yStates = new Map<string, { get(): unknown }>();
  let a11yRole: string | { get(): unknown } | undefined;
  const labelSyncs: Array<{ naming: boolean; activation: boolean }> = [];
  const exposed = new Map<string, unknown>();
  const createdCbs: Array<(run: RunHandle<PropsBaseType>) => void> = [];
  const rawWatchers: Array<(run: RunHandle<PropsBaseType>, raw: Record<string, unknown>) => void> =
    [];
  let rawProps = { ...initialProps };

  const makeState = <T>(initial: T) => {
    let current = initial;
    return {
      get: () => current,
      set: (next: T) => {
        current = next;
      },
    };
  };

  const def = {
    props: {
      define() {},
      watchRawAll(cb: (run: RunHandle<PropsBaseType>, raw: Record<string, unknown>) => void) {
        rawWatchers.push(cb);
      },
    },
    state: {
      bool: (_name: string, init: boolean) => makeState(init),
      string: (_name: string, init: string) => makeState(init),
      numberDiscrete: (_name: string, init: number) => makeState(init),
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

  const a11yFacade = {
    role(role: string | { get(): unknown }) {
      a11yRole = role;
    },
    name() {},
    nameFromContent() {},
    state(key: string, handle: { get(): unknown }) {
      a11yStates.set(key, handle);
    },
    action() {},
  };

  const controlLabelFacade = {
    label() {
      return {
        sync(options: { naming: boolean; activation: boolean }) {
          labelSyncs.push({ ...options });
        },
      };
    },
    target() {},
  };

  const run = {
    props: {
      getRaw: () => rawProps,
    },
    expose: {
      emit() {},
    },
    context: {
      read() {
        return {};
      },
      update() {},
    },
  } as unknown as RunHandle<PropsBaseType>;

  enterActiveAsHookContext({
    def,
    rt: {} as any,
    facades: { a11y: a11yFacade, 'control-label': controlLabelFacade },
    ports: {},
  });
  try {
    proto.setup(def);
  } finally {
    exitActiveAsHookContext();
  }

  for (const cb of createdCbs) cb(run);

  return {
    exposed,
    labelSyncs,
    readRole() {
      return typeof a11yRole === 'string' ? a11yRole : a11yRole?.get();
    },
    readA11y(key: string) {
      return a11yStates.get(key)?.get();
    },
    updateProps(next: Record<string, unknown>) {
      rawProps = { ...rawProps, ...next };
      for (const cb of rawWatchers) cb(run, rawProps);
    },
  };
}

describe('0.4 Authoring a11y expansion: range/orientation states, dynamic role, and dynamic control-label', () => {
  it('bridges valueMin, valueMax, valueNow, valueText, and orientation including non-finite withdrawal', () => {
    const proto = definePrototype({
      rootSurface: {
        resolution: { kind: 'host' },
        layout: {
          kind: 'explicit',
          targets: {
            react: 'block',
            vue3: 'block',
            vue2: 'block',
            'web-components': 'block',
            gpui: 'box',
            flutter: 'box',
          },
        },
      },
      name: 'range-orientation-runtime',
      setup(def) {
        const valueMin = def.state.define<number>('valueMin', { initialize: () => 0 });
        const valueMax = def.state.define<number>('valueMax', { initialize: () => 100 });
        const valueNow = def.state.define<number>('valueNow', { initialize: () => 42.5 });
        const valueText = def.state.define<string>('valueText', { initialize: () => '42.5%' });
        const orientation = def.state.define<AccessibleOrientationValue>('orientation', {
          initialize: () => 'horizontal',
        });

        const a11y = asAccessible();
        a11y.role('slider');
        a11y.state('valueMin', valueMin);
        a11y.state('valueMax', valueMax);
        a11y.state('valueNow', valueNow);
        a11y.state('valueText', valueText);
        a11y.state('orientation', orientation);

        def.expose.action(
          'makeIndeterminate',
          def.action('makeIndeterminate', (run) => {
            run.set(valueMin, -10);
            run.set(valueMax, Number.POSITIVE_INFINITY);
            run.set(valueNow, Number.NaN);
            run.set(valueText, '');
            run.set(orientation, 'vertical');
          })
        );
        return (r) => null;
      },
    });

    const mounted = mountAuthoring(proto);
    expect(mounted.readRole()).toBe('slider');
    expect(mounted.readA11y('valueMin')).toBe('0');
    expect(mounted.readA11y('valueMax')).toBe('100');
    expect(mounted.readA11y('valueNow')).toBe('42.5');
    expect(mounted.readA11y('valueText')).toBe('42.5%');
    expect(mounted.readA11y('orientation')).toBe('horizontal');

    (mounted.exposed.get('makeIndeterminate') as () => void)();
    expect(mounted.readA11y('valueMin')).toBe('-10');
    expect(mounted.readA11y('valueMax')).toBe('');
    expect(mounted.readA11y('valueNow')).toBe('');
    expect(mounted.readA11y('valueText')).toBe('');
    expect(mounted.readA11y('orientation')).toBe('vertical');
  });

  it('bridges dynamic reactive asAccessible().role(...) including empty withdrawal for decorative elements', () => {
    const proto = definePrototype({
      rootSurface: {
        resolution: { kind: 'host' },
        layout: {
          kind: 'explicit',
          targets: {
            react: 'block',
            vue3: 'block',
            vue2: 'block',
            'web-components': 'block',
            gpui: 'box',
            flutter: 'box',
          },
        },
      },
      name: 'dynamic-role-runtime',
      setup(def) {
        const role = def.state.define<AccessibleRoleValue>('role', { initialize: () => 'status' });
        asAccessible().role(role);
        def.expose.action(
          'setRole',
          def.action<[AccessibleRoleValue], void>('setRole', (run, next) => run.set(role, next))
        );
        return (r) => null;
      },
    });

    const mounted = mountAuthoring(proto);
    expect(mounted.readRole()).toBe('status');

    const setRole = mounted.exposed.get('setRole') as (next: AccessibleRoleValue) => void;
    setRole('alert');
    expect(mounted.readRole()).toBe('alert');
    setRole('');
    expect(mounted.readRole()).toBe('');
    setRole('separator');
    expect(mounted.readRole()).toBe('separator');
  });

  it('bridges dynamic BoolIn for asControlLabel().label({ naming, activation }) across prop and state updates', () => {
    const proto = definePrototype({
      rootSurface: {
        resolution: { kind: 'host' },
        layout: {
          kind: 'explicit',
          targets: {
            react: 'block',
            vue3: 'block',
            vue2: 'block',
            'web-components': 'block',
            gpui: 'box',
            flutter: 'box',
          },
        },
      },
      name: 'dynamic-control-label-runtime',
      setup(def) {
        const props = def.props.define({
          naming: { type: 'boolean', default: true },
        });
        const activation = def.state.define<boolean>('activation', { initialize: () => true });
        asControlLabel().label({ naming: props.naming, activation });
        def.expose.action(
          'toggleActivation',
          def.action('toggleActivation', (run) => run.set(activation, !run.get(activation)))
        );
        return (r) => null;
      },
    });

    const mounted = mountAuthoring(proto, { naming: true });
    expect(mounted.labelSyncs).toEqual([{ naming: true, activation: true }]);

    mounted.updateProps({ naming: false });
    expect(mounted.labelSyncs).toEqual([
      { naming: true, activation: true },
      { naming: false, activation: true },
    ]);

    (mounted.exposed.get('toggleActivation') as () => void)();
    expect(mounted.labelSyncs).toEqual([
      { naming: true, activation: true },
      { naming: false, activation: true },
      { naming: false, activation: false },
    ]);
  });

  it('rejects invalid roles, invalid range/orientation values, duplicate declarations, and non-boolean control-label inputs', () => {
    const invalidStaticRole = definePrototype({
      rootSurface: {
        resolution: { kind: 'host' },
        layout: {
          kind: 'explicit',
          targets: {
            react: 'block',
            vue3: 'block',
            vue2: 'block',
            'web-components': 'block',
            gpui: 'box',
            flutter: 'box',
          },
        },
      },
      name: 'invalid-static-role',
      setup() {
        asAccessible().role('not-a-role' as any);
        return (r) => null;
      },
    });
    expect(() => mountAuthoring(invalidStaticRole)).toThrow(/valid WAI-ARIA role/);

    const emptyStaticRole = definePrototype({
      rootSurface: {
        resolution: { kind: 'host' },
        layout: {
          kind: 'explicit',
          targets: {
            react: 'block',
            vue3: 'block',
            vue2: 'block',
            'web-components': 'block',
            gpui: 'box',
            flutter: 'box',
          },
        },
      },
      name: 'empty-static-role',
      setup() {
        asAccessible().role('' as any);
        return (r) => null;
      },
    });
    expect(() => mountAuthoring(emptyStaticRole)).toThrow(/valid WAI-ARIA role/);

    const duplicateRole = definePrototype({
      rootSurface: {
        resolution: { kind: 'host' },
        layout: {
          kind: 'explicit',
          targets: {
            react: 'block',
            vue3: 'block',
            vue2: 'block',
            'web-components': 'block',
            gpui: 'box',
            flutter: 'box',
          },
        },
      },
      name: 'duplicate-role',
      setup() {
        const a11y = asAccessible();
        a11y.role('dialog');
        a11y.role('alertdialog');
        return (r) => null;
      },
    });
    expect(() => mountAuthoring(duplicateRole)).toThrow(/duplicate asAccessible\(\)\.role/);

    const invalidDynamicRole = definePrototype({
      rootSurface: {
        resolution: { kind: 'host' },
        layout: {
          kind: 'explicit',
          targets: {
            react: 'block',
            vue3: 'block',
            vue2: 'block',
            'web-components': 'block',
            gpui: 'box',
            flutter: 'box',
          },
        },
      },
      name: 'invalid-dynamic-role',
      setup(def) {
        const bad = def.state.define<string>('bad', { initialize: () => 'bogus-role' });
        asAccessible().role(bad as any);
        return (r) => null;
      },
    });
    expect(() => mountAuthoring(invalidDynamicRole)).toThrow(/valid WAI-ARIA role/);

    const invalidOrientation = definePrototype({
      rootSurface: {
        resolution: { kind: 'host' },
        layout: {
          kind: 'explicit',
          targets: {
            react: 'block',
            vue3: 'block',
            vue2: 'block',
            'web-components': 'block',
            gpui: 'box',
            flutter: 'box',
          },
        },
      },
      name: 'invalid-orientation',
      setup(def) {
        const bad = def.state.define<string>('bad', { initialize: () => 'diagonal' });
        asAccessible().state('orientation', bad as any);
        return (r) => null;
      },
    });
    expect(() => mountAuthoring(invalidOrientation)).toThrow(/horizontal, vertical/);

    const nonNumericValueNow = definePrototype({
      rootSurface: {
        resolution: { kind: 'host' },
        layout: {
          kind: 'explicit',
          targets: {
            react: 'block',
            vue3: 'block',
            vue2: 'block',
            'web-components': 'block',
            gpui: 'box',
            flutter: 'box',
          },
        },
      },
      name: 'non-numeric-valuenow',
      setup(def) {
        const bad = def.state.define<string>('bad', { initialize: () => '50' });
        asAccessible().state('valueNow', bad as any);
        return (r) => null;
      },
    });
    expect(() => mountAuthoring(nonNumericValueNow)).toThrow(/requires a number value/);

    const nonStringValueText = definePrototype({
      rootSurface: {
        resolution: { kind: 'host' },
        layout: {
          kind: 'explicit',
          targets: {
            react: 'block',
            vue3: 'block',
            vue2: 'block',
            'web-components': 'block',
            gpui: 'box',
            flutter: 'box',
          },
        },
      },
      name: 'non-string-valuetext',
      setup(def) {
        const bad = def.state.define<number>('bad', { initialize: () => 50 });
        asAccessible().state('valueText', bad as any);
        return (r) => null;
      },
    });
    expect(() => mountAuthoring(nonStringValueText)).toThrow(/requires a string value/);

    const nonBoolControlLabel = definePrototype({
      rootSurface: {
        resolution: { kind: 'host' },
        layout: {
          kind: 'explicit',
          targets: {
            react: 'block',
            vue3: 'block',
            vue2: 'block',
            'web-components': 'block',
            gpui: 'box',
            flutter: 'box',
          },
        },
      },
      name: 'non-bool-control-label',
      setup(def) {
        const bad = def.state.define<string>('bad', { initialize: () => 'yes' });
        asControlLabel().label({ naming: bad as any, activation: true });
        return (r) => null;
      },
    });
    expect(() => mountAuthoring(nonBoolControlLabel)).toThrow(/naming requires a boolean value/);

    const duplicateControlLabel = definePrototype({
      rootSurface: {
        resolution: { kind: 'host' },
        layout: {
          kind: 'explicit',
          targets: {
            react: 'block',
            vue3: 'block',
            vue2: 'block',
            'web-components': 'block',
            gpui: 'box',
            flutter: 'box',
          },
        },
      },
      name: 'duplicate-control-label',
      setup() {
        const cl = asControlLabel();
        cl.label({ naming: true, activation: true });
        cl.label({ naming: false, activation: false });
        return (r) => null;
      },
    });
    expect(() => mountAuthoring(duplicateControlLabel)).toThrow(
      /duplicate asControlLabel\(\)\.label/
    );
  });
});
