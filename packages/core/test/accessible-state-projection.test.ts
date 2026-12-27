import { describe, expect, it } from 'vitest';
import {
  asAccessible,
  bindAuthoring,
  definePrototype,
  type AccessibleAutocompleteValue,
  type AccessibleCheckedValue,
  type AccessibleHasPopupValue,
  type AccessibleLiveValue,
} from '../src/authoring';
import { enterActiveAsHookContext, exitActiveAsHookContext } from '../src/internal';
import type { DefHandle, RunHandle } from '../src/handles';
import type { PropsBaseType } from '@proto.ui/types';

function mountAuthoring(
  proto: ReturnType<typeof definePrototype>,
  initialProps: Record<string, unknown> = {}
) {
  const a11yStates = new Map<string, { get(): unknown }>();
  const a11yRoles: string[] = [];
  const exposed = new Map<string, unknown>();
  const createdCbs: Array<(run: RunHandle<PropsBaseType>) => void> = [];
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
      watchRawAll() {},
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
    role(role: string) {
      a11yRoles.push(role);
    },
    name() {},
    nameFromContent() {},
    state(key: string, handle: { get(): unknown }) {
      a11yStates.set(key, handle);
    },
    action() {},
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
    facades: { a11y: a11yFacade },
    ports: {},
  });
  try {
    proto.setup(def);
  } finally {
    exitActiveAsHookContext();
  }

  for (const cb of createdCbs) cb(run);

  return {
    a11yRoles,
    a11yStates,
    exposed,
    readA11y(key: string) {
      return a11yStates.get(key)?.get();
    },
  };
}

describe('FR-1: typed accessible state projection in @proto.ui/core/authoring', () => {
  it('bridges all 20 typed accessible states and projects reactive updates cleanly', () => {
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
      name: 'all-accessible-states',
      setup(def) {
        const pressed = def.state.define<boolean>('pressed', { initialize: () => false });
        const disabled = def.state.define<boolean>('disabled', { initialize: () => false });
        const checked = def.state.define<AccessibleCheckedValue>('checked', {
          initialize: () => 'false',
        });
        const readOnly = def.state.define<boolean>('readOnly', { initialize: () => false });
        const required = def.state.define<boolean>('required', { initialize: () => true });
        const expanded = def.state.define<boolean>('expanded', { initialize: () => false });
        const hasPopup = def.state.define<AccessibleHasPopupValue>('hasPopup', {
          initialize: () => 'dialog',
        });
        const selected = def.state.define<boolean>('selected', { initialize: () => false });
        const modal = def.state.define<boolean>('modal', { initialize: () => true });
        const busy = def.state.define<boolean>('busy', { initialize: () => false });
        const live = def.state.define<AccessibleLiveValue>('live', { initialize: () => 'polite' });
        const atomic = def.state.define<boolean>('atomic', { initialize: () => true });
        const autocomplete = def.state.define<AccessibleAutocompleteValue>('autocomplete', {
          initialize: () => 'list',
        });
        const multiSelectable = def.state.define<boolean>('multiSelectable', {
          initialize: () => false,
        });
        const rowCount = def.state.define<number>('rowCount', { initialize: () => 4 });
        const columnCount = def.state.define<number>('columnCount', { initialize: () => 3 });
        const rowIndex = def.state.define<number>('rowIndex', { initialize: () => 2 });
        const columnIndex = def.state.define<number>('columnIndex', { initialize: () => 1 });
        const rowSpan = def.state.define<number>('rowSpan', { initialize: () => 1 });
        const columnSpan = def.state.define<number>('columnSpan', { initialize: () => 2 });

        const a11y = asAccessible();
        a11y.role('gridcell');
        a11y.state('pressed', pressed);
        a11y.state('disabled', disabled);
        a11y.state('checked', checked);
        a11y.state('readOnly', readOnly);
        a11y.state('required', required);
        a11y.state('expanded', expanded);
        a11y.state('hasPopup', hasPopup);
        a11y.state('selected', selected);
        a11y.state('modal', modal);
        a11y.state('busy', busy);
        a11y.state('live', live);
        a11y.state('atomic', atomic);
        a11y.state('autocomplete', autocomplete);
        a11y.state('multiSelectable', multiSelectable);
        a11y.state('rowCount', rowCount);
        a11y.state('columnCount', columnCount);
        a11y.state('rowIndex', rowIndex);
        a11y.state('columnIndex', columnIndex);
        a11y.state('rowSpan', rowSpan);
        a11y.state('columnSpan', columnSpan);

        const update = def.action('update', (run) => {
          run.set(pressed, true);
          run.set(disabled, true);
          run.set(checked, 'mixed');
          run.set(readOnly, true);
          run.set(required, false);
          run.set(expanded, true);
          run.set(hasPopup, 'listbox');
          run.set(selected, true);
          run.set(modal, false);
          run.set(busy, true);
          run.set(live, 'assertive');
          run.set(atomic, false);
          run.set(autocomplete, 'both');
          run.set(multiSelectable, true);
          run.set(rowCount, -1);
          run.set(columnCount, 5);
          run.set(rowIndex, 3);
          run.set(columnIndex, 4);
          run.set(rowSpan, 2);
          run.set(columnSpan, 3);
        });
        def.expose.action('update', update);

        return (r) => null;
      },
    });

    const mounted = mountAuthoring(proto);
    expect(mounted.a11yRoles).toEqual(['gridcell']);
    expect(mounted.readA11y('pressed')).toBe(false);
    expect(mounted.readA11y('checked')).toBe('false');
    expect(mounted.readA11y('hasPopup')).toBe('dialog');
    expect(mounted.readA11y('live')).toBe('polite');
    expect(mounted.readA11y('autocomplete')).toBe('list');
    expect(mounted.readA11y('multiSelectable')).toBe(false);
    expect(mounted.readA11y('rowCount')).toBe(4);
    expect(mounted.readA11y('columnSpan')).toBe(2);

    (mounted.exposed.get('update') as () => void)();
    expect(mounted.readA11y('pressed')).toBe(true);
    expect(mounted.readA11y('disabled')).toBe(true);
    expect(mounted.readA11y('checked')).toBe('mixed');
    expect(mounted.readA11y('readOnly')).toBe(true);
    expect(mounted.readA11y('required')).toBe(false);
    expect(mounted.readA11y('expanded')).toBe(true);
    expect(mounted.readA11y('hasPopup')).toBe('listbox');
    expect(mounted.readA11y('selected')).toBe(true);
    expect(mounted.readA11y('modal')).toBe(false);
    expect(mounted.readA11y('busy')).toBe(true);
    expect(mounted.readA11y('live')).toBe('assertive');
    expect(mounted.readA11y('atomic')).toBe(false);
    expect(mounted.readA11y('autocomplete')).toBe('both');
    expect(mounted.readA11y('multiSelectable')).toBe(true);
    expect(mounted.readA11y('rowCount')).toBe(-1);
    expect(mounted.readA11y('columnCount')).toBe(5);
    expect(mounted.readA11y('rowIndex')).toBe(3);
    expect(mounted.readA11y('columnIndex')).toBe(4);
    expect(mounted.readA11y('rowSpan')).toBe(2);
    expect(mounted.readA11y('columnSpan')).toBe(3);
  });

  it('normalizes boolean handles for checked and hasPopup to canonical ARIA tokens', () => {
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
      name: 'bool-checked-haspopup',
      setup(def) {
        const checked = def.state.define<boolean>('checked', { initialize: () => false });
        const hasPopup = def.state.define<boolean>('hasPopup', { initialize: () => true });
        const a11y = asAccessible();
        a11y.state('checked', checked);
        a11y.state('hasPopup', hasPopup);
        def.expose.action(
          'flip',
          def.action('flip', (run) => {
            run.set(checked, true);
            run.set(hasPopup, false);
          })
        );
        return (r) => null;
      },
    });
    const mounted = mountAuthoring(proto);
    expect(mounted.readA11y('checked')).toBe('false');
    expect(mounted.readA11y('hasPopup')).toBe('true');
    (mounted.exposed.get('flip') as () => void)();
    expect(mounted.readA11y('checked')).toBe('true');
    expect(mounted.readA11y('hasPopup')).toBe('false');
  });

  it('rejects unknown keys, duplicate declarations, non-handles, and non-setup calls', () => {
    const unknownKeyProto = definePrototype({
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
      name: 'bad-unknown-key',
      setup(def) {
        const s = def.state.define<boolean>('s', { initialize: () => false });
        (asAccessible().state as any)('colCount', s);
        return (r) => null;
      },
    });
    expect(() => mountAuthoring(unknownKeyProto)).toThrow(
      /unsupported asAccessible\(\)\.state key/
    );

    const duplicateKeyProto = definePrototype({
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
      name: 'bad-dup-key',
      setup(def) {
        const a = def.state.define<boolean>('a', { initialize: () => false });
        const b = def.state.define<boolean>('b', { initialize: () => true });
        asAccessible().state('selected', a);
        asAccessible().state('selected', b);
        return (r) => null;
      },
    });
    expect(() => mountAuthoring(duplicateKeyProto)).toThrow(
      /duplicate asAccessible\(\)\.state key/
    );

    const nonHandleProto = definePrototype({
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
      name: 'bad-non-handle',
      setup() {
        (asAccessible().state as any)('expanded', true);
        return (r) => null;
      },
    });
    expect(() => mountAuthoring(nonHandleProto)).toThrow(/requires an owned read handle/);

    const nonSetupProto = definePrototype({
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
      name: 'bad-non-setup',
      setup(def) {
        const s = def.state.define<boolean>('s', { initialize: () => false });
        const a11y = asAccessible();
        def.expose.action(
          'late',
          def.action('late', () => {
            a11y.state('busy', s);
          })
        );
        return (r) => null;
      },
    });
    const mounted = mountAuthoring(nonSetupProto);
    expect(() => (mounted.exposed.get('late') as () => void)()).toThrow(/requires setup/);
  });

  it('atomically rejects invalid runtime values without corrupting prior state', () => {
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
      name: 'atomic-invalid-values',
      setup(def) {
        const live = def.state.define<AccessibleLiveValue>('live', { initialize: () => 'polite' });
        const checked = def.state.define<AccessibleCheckedValue>('checked', {
          initialize: () => 'false',
        });
        const hasPopup = def.state.define<AccessibleHasPopupValue>('hasPopup', {
          initialize: () => 'menu',
        });
        const autocomplete = def.state.define<AccessibleAutocompleteValue>('autocomplete', {
          initialize: () => 'list',
        });
        const multiSelectable = def.state.define<boolean>('multiSelectable', {
          initialize: () => true,
        });
        const rowCount = def.state.define<number>('rowCount', { initialize: () => 2 });

        const a11y = asAccessible();
        a11y.state('live', live);
        a11y.state('checked', checked);
        a11y.state('hasPopup', hasPopup);
        a11y.state('autocomplete', autocomplete);
        a11y.state('multiSelectable', multiSelectable);
        a11y.state('rowCount', rowCount);

        def.expose.state('live', live);
        def.expose.action(
          'badLive',
          def.action('badLive', (run) => {
            run.set(live, 'loud' as any);
          })
        );
        def.expose.action(
          'badChecked',
          def.action('badChecked', (run) => {
            run.set(checked, 123 as any);
          })
        );
        def.expose.action(
          'badPopup',
          def.action('badPopup', (run) => {
            run.set(hasPopup, 'foo' as any);
          })
        );
        def.expose.action(
          'badAutocomplete',
          def.action('badAutocomplete', (run) => {
            run.set(autocomplete, 'all' as any);
          })
        );
        def.expose.action(
          'badMultiSelectable',
          def.action('badMultiSelectable', (run) => {
            run.set(multiSelectable, 'true' as any);
          })
        );
        def.expose.action(
          'badRowCount',
          def.action('badRowCount', (run) => {
            run.set(rowCount, '2' as any);
          })
        );
        return (r) => null;
      },
    });

    const mounted = mountAuthoring(proto);
    const readLive = () => (mounted.exposed.get('live') as { get(): unknown }).get();

    for (const [actionName, pattern] of [
      ['badLive', /requires one of: off, polite, assertive/],
      ['badChecked', /requires a boolean or one of: true, false, mixed/],
      ['badPopup', /requires a boolean or one of: false, true, menu, listbox, tree, grid, dialog/],
      ['badAutocomplete', /requires one of: none, inline, list, both/],
      ['badMultiSelectable', /requires a boolean value/],
      ['badRowCount', /requires a number value/],
    ] as const) {
      expect(() => (mounted.exposed.get(actionName) as () => void)()).toThrow(TypeError);
      expect(() => (mounted.exposed.get(actionName) as () => void)()).toThrow(pattern);
    }

    // Prior valid values remain untouched after failed atomic writes.
    expect(readLive()).toBe('polite');
    expect(mounted.readA11y('live')).toBe('polite');
    expect(mounted.readA11y('checked')).toBe('false');
    expect(mounted.readA11y('hasPopup')).toBe('menu');
    expect(mounted.readA11y('autocomplete')).toBe('list');
    expect(mounted.readA11y('multiSelectable')).toBe(true);
    expect(mounted.readA11y('rowCount')).toBe(2);

    // Ensure bindAuthoring export stays exercised without error.
    expect(typeof bindAuthoring).toBe('function');
  });
});
