import { describe, expect, it } from 'vitest';
import type { AnatomyPartView, DefHandle, Prototype, RunHandle } from '@proto.ui/core';
import {
  createAnatomyFamily,
  definePrototype,
  type HitParticipationMode,
  type OrderedParts,
  type PartView,
  type TableCoordinates,
} from '../src/authoring.ts';
import { enterActiveAsHookContext, exitActiveAsHookContext } from '../src/internal.ts';

function createPartView(
  id: string,
  role: string,
  exposes: Record<string, unknown>
): AnatomyPartView {
  return {
    id,
    role,
    hasExpose(key: string) {
      return Object.hasOwn(exposes, key);
    },
    getExpose(key: string) {
      return exposes[key];
    },
    hasHook() {
      return false;
    },
  };
}

function createTestHarness(options?: {
  facades?: Record<string, unknown>;
  getParts?: (role: string) => readonly AnatomyPartView[];
  getAllParts?: () => readonly AnatomyPartView[];
  getSelfIndex?: () => number;
}) {
  const lifecycle = {
    created: [] as Array<(run: RunHandle<any>) => void>,
    mounted: [] as Array<(run: RunHandle<any>) => void>,
    unmounted: [] as Array<(run: RunHandle<any>) => void>,
    beforeDispose: [] as Array<(run: RunHandle<any>) => void>,
  };
  const exposes = new Map<string, unknown>();
  const states = new Map<string, { value: unknown; watchers: Array<(next: unknown) => void> }>();
  let stateSeq = 0;

  function makeState(name: string, initial: unknown) {
    const id = `${name}#${++stateSeq}`;
    const entry = { value: initial, watchers: [] as Array<(next: unknown) => void> };
    states.set(id, entry);
    return {
      get: () => entry.value,
      set: (next: unknown) => {
        entry.value = next;
        for (const w of [...entry.watchers]) w(next);
      },
      setDefault: () => undefined,
      watch: (cb: (next: unknown) => void) => {
        entry.watchers.push(cb);
        return () => {
          const idx = entry.watchers.indexOf(cb);
          if (idx >= 0) entry.watchers.splice(idx, 1);
        };
      },
    };
  }

  const def = {
    lifecycle: {
      onCreated: (cb: (run: RunHandle<any>) => void) => lifecycle.created.push(cb),
      onMounted: (cb: (run: RunHandle<any>) => void) => lifecycle.mounted.push(cb),
      onUpdated: () => undefined,
      onUnmounted: (cb: (run: RunHandle<any>) => void) => lifecycle.unmounted.push(cb),
      onBeforeDispose: (cb: (run: RunHandle<any>) => void) => lifecycle.beforeDispose.push(cb),
    },
    props: {
      define: () => undefined,
      setDefaults: () => undefined,
      watch: () => () => undefined,
      watchAll: () => () => undefined,
      watchRaw: () => () => undefined,
      watchRawAll: () => () => undefined,
    },
    state: {
      bool: (name: string, initial: boolean) => makeState(name, initial),
      string: (name: string, initial: string) => makeState(name, initial),
      numberDiscrete: (name: string, initial: number) => makeState(name, initial),
      numberRange: (name: string, initial: number) => makeState(name, initial),
      enum: (name: string, initial: string) => makeState(name, initial),
    },
    feedback: {
      material: { declare: () => () => undefined, use: () => () => undefined },
      style: { use: () => () => undefined },
    },
    rule: () => ({ id: 1, dispose: () => undefined }),
    expose: Object.assign(() => undefined, {
      event: (key: string) => exposes.set(`event:${key}`, true),
      state: (key: string, handle: unknown) => exposes.set(key, handle),
      value: (key: string, val: unknown) => exposes.set(key, val),
      method: (key: string, fn: unknown) => exposes.set(key, fn),
    }),
    event: {
      on: () => ({}) as never,
      off: () => undefined,
      onGlobal: () => ({}) as never,
    },
    context: {
      provide: () => undefined,
      subscribe: () => () => undefined,
      trySubscribe: () => () => undefined,
      trySubscribeAncestor: () => () => undefined,
    },
    anatomy: {
      claim: () => undefined,
      subscribeParts: () => () => undefined,
    },
  } as unknown as DefHandle<any>;

  const run = {
    update: () => undefined,
    lifecycle: {
      setPresent: () => undefined,
      captureViewOperation: () => null,
    },
    meta: { get: () => undefined },
    props: { get: () => ({}), getRaw: () => ({}), isProvided: () => false },
    context: {
      read: () => ({}),
      tryRead: () => null,
      tryReadAncestor: () => null,
      update: () => undefined,
      tryUpdate: () => false,
    },
    expose: { emit: () => undefined },
    feedback: {
      presence: {},
      style: { patch: () => undefined, suppress: () => undefined, clearPatch: () => undefined },
    },
    anatomy: {
      has: () => false,
      parts: () => [],
      partsOf: (_family: unknown, role: string) => options?.getParts?.(role) ?? [],
      descendantsOf: () => [],
      order: {
        version: () => 1,
        parts: () => options?.getAllParts?.() ?? [],
        partsOf: (_family: unknown, role: string) => options?.getParts?.(role) ?? [],
        indexOfSelf: () => options?.getSelfIndex?.() ?? 0,
        prevOfSelf: () => null,
        nextOfSelf: () => null,
      },
    },
  } as unknown as RunHandle<any>;

  function mount(proto: Prototype) {
    enterActiveAsHookContext({
      def,
      rt: {} as never,
      facades: options?.facades ?? {},
      ports: {},
    });
    try {
      proto.setup(def);
    } finally {
      exitActiveAsHookContext();
    }
    for (const cb of lifecycle.created) cb(run);
    for (const cb of lifecycle.mounted) cb(run);
    return {
      exposes,
      getState: (key: string) => (exposes.get(key) as { get(): unknown }).get(),
      callAction: (key: string, ...args: unknown[]) =>
        (exposes.get(key) as (...a: unknown[]) => unknown)(...args),
      unmount() {
        for (const cb of lifecycle.unmounted) cb(run);
        for (const cb of lifecycle.beforeDispose) cb(run);
      },
    };
  }

  return { mount, def, run };
}

describe('FR-4 portable collection & hit semantics (authoring runtime)', () => {
  it('supports Menu/Listbox roving focus, typeahead, and dynamic insert/move/delete with stable part identity', () => {
    const family = createAnatomyFamily('menu-fr4', {
      roles: {
        root: {},
        item: {
          states: { label: 'string', disabled: 'boolean' },
          actions: { activate: [] },
        },
      },
    });

    const rootPart = createPartView('pui-part-root', 'root', {});
    const partA = createPartView('pui-part-a', 'item', {
      label: { get: () => 'Café' },
      disabled: { get: () => false },
    });
    const partB = createPartView('pui-part-b', 'item', {
      label: { get: () => 'Banana' },
      disabled: { get: () => true },
    });
    const partC = createPartView('pui-part-c', 'item', {
      label: { get: () => 'Cherry' },
      disabled: { get: () => false },
    });
    const partD = createPartView('pui-part-d', 'item', {
      label: { get: () => 'Date' },
      disabled: { get: () => false },
    });

    let currentItems: AnatomyPartView[] = [partA, partB, partC];

    const proto = definePrototype({
      name: 'menu-root-fr4',
      setup(def) {
        def.anatomy.claim(family, { role: 'root' });
        const activeId = def.state.define<string>('activeId', { initialize: () => '' });
        const activeLabel = def.state.define<string>('activeLabel', { initialize: () => '' });
        const selfId = def.state.define<string>('selfId', { initialize: () => '' });
        const snapshotOrder = def.state.define<string>('snapshotOrder', { initialize: () => '' });

        const syncSelf = def.action('syncSelf', (run) => {
          run.set(selfId, run.anatomy.order.idOfSelf(family));
        });

        const move = def.action<[number, boolean], void>('move', (run, delta, wrap) => {
          const enabled = run.anatomy.order.partsOf(family, 'item').where('disabled', false);
          if (enabled.length === 0) {
            run.set(activeId, '');
            run.set(activeLabel, '');
            return;
          }
          const currentIdx = enabled.indexOfId(run.get(activeId));
          const nextIdx = enabled.step(currentIdx, delta, wrap);
          const nextPart = enabled.at(nextIdx);
          run.set(activeId, nextPart.id());
          run.set(activeLabel, nextPart.get('label'));
        });

        const typeahead = def.action<[string], void>('typeahead', (run, query) => {
          const enabled = run.anatomy.order.partsOf(family, 'item').where('disabled', false);
          const currentIdx = enabled.indexOfId(run.get(activeId));
          const start = currentIdx >= 0 ? currentIdx + 1 : 0;
          const hit = enabled.matchPrefix('label', query, start);
          if (hit >= 0) {
            const target = enabled.at(hit);
            run.set(activeId, target.id());
            run.set(activeLabel, target.get('label'));
          }
        });

        const reconcile = def.action('reconcile', (run) => {
          const enabled = run.anatomy.order.partsOf(family, 'item').where('disabled', false);
          const labels: string[] = [];
          for (let i = 0; i < enabled.length; i++) labels.push(enabled.at(i).get('label'));
          run.set(snapshotOrder, labels.join(','));
          if (enabled.length === 0) {
            run.set(activeId, '');
            run.set(activeLabel, '');
            return;
          }
          const existingIdx = enabled.indexOfId(run.get(activeId));
          if (existingIdx < 0) {
            const first = enabled.at(0);
            run.set(activeId, first.id());
            run.set(activeLabel, first.get('label'));
          }
        });

        def.expose.state('activeId', activeId);
        def.expose.state('activeLabel', activeLabel);
        def.expose.state('selfId', selfId);
        def.expose.state('snapshotOrder', snapshotOrder);
        def.expose.action('syncSelf', syncSelf);
        def.expose.action('move', move);
        def.expose.action('typeahead', typeahead);
        def.expose.action('reconcile', reconcile);
        return (r) => r.el('div', {}, [r.slot()]);
      },
    });

    const mounted = createTestHarness({
      getParts: (role) => (role === 'root' ? [rootPart] : currentItems),
      getSelfIndex: () => 0,
    }).mount(proto);

    mounted.callAction('syncSelf');
    expect(mounted.getState('selfId')).toBe('pui-part-root');

    // Initial move selects Café (skips disabled Banana)
    mounted.callAction('move', 1, true);
    expect(mounted.getState('activeId')).toBe('pui-part-a');
    expect(mounted.getState('activeLabel')).toBe('Café');

    // Step forward skips disabled Banana -> Cherry
    mounted.callAction('move', 1, false);
    expect(mounted.getState('activeId')).toBe('pui-part-c');
    expect(mounted.getState('activeLabel')).toBe('Cherry');

    // Clamp at end when wrap=false
    mounted.callAction('move', 1, false);
    expect(mounted.getState('activeId')).toBe('pui-part-c');

    // Wrap to start when wrap=true -> back to Café
    mounted.callAction('move', 1, true);
    expect(mounted.getState('activeId')).toBe('pui-part-a');

    // Unicode diacritic-folded typeahead skips disabled Banana ('b') and matches 'ch' / 'CAFE'
    mounted.callAction('typeahead', 'b');
    expect(mounted.getState('activeId')).toBe('pui-part-a');
    mounted.callAction('typeahead', 'ch');
    expect(mounted.getState('activeId')).toBe('pui-part-c');
    mounted.callAction('typeahead', 'CAFE');
    expect(mounted.getState('activeId')).toBe('pui-part-a');

    // Dynamic MOVE: reorder [C, B, A] -> Café's id stays identical!
    currentItems = [partC, partB, partA];
    mounted.callAction('reconcile');
    expect(mounted.getState('snapshotOrder')).toBe('Cherry,Café');
    expect(mounted.getState('activeId')).toBe('pui-part-a');
    expect(mounted.getState('activeLabel')).toBe('Café');

    // Dynamic INSERT: add Date at front
    currentItems = [partD, partC, partB, partA];
    mounted.callAction('reconcile');
    expect(mounted.getState('snapshotOrder')).toBe('Date,Cherry,Café');
    expect(mounted.getState('activeId')).toBe('pui-part-a');

    // Dynamic DELETE of active item (partA) -> falls back deterministically to first enabled item (Date)
    currentItems = [partD, partC, partB];
    mounted.callAction('reconcile');
    expect(mounted.getState('snapshotOrder')).toBe('Date,Cherry');
    expect(mounted.getState('activeId')).toBe('pui-part-d');
    expect(mounted.getState('activeLabel')).toBe('Date');
  });

  it('projects 2D TableCoordinates with rowSpan/columnSpan across insert/move/delete and marks invalid spans', () => {
    const family = createAnatomyFamily('table-fr4', {
      roles: {
        root: {},
        row: {},
        cell: {
          states: { rowId: 'string', rowSpan: 'number', colSpan: 'number' },
        },
      },
    });

    const row1 = createPartView('row-1', 'row', {});
    const row2 = createPartView('row-2', 'row', {});
    const spanState = { c3RowSpan: 1 };

    const cell1 = createPartView('cell-1', 'cell', {
      rowId: { get: () => 'row-1' },
      rowSpan: { get: () => 2 },
      colSpan: { get: () => 1 },
    });
    const cell2 = createPartView('cell-2', 'cell', {
      rowId: { get: () => 'row-1' },
      rowSpan: { get: () => 1 },
      colSpan: { get: () => 2 },
    });
    const cell3 = createPartView('cell-3', 'cell', {
      rowId: { get: () => 'row-2' },
      rowSpan: { get: () => spanState.c3RowSpan },
      colSpan: { get: () => 1 },
    });

    let rows: AnatomyPartView[] = [row1, row2];
    const cells: AnatomyPartView[] = [cell1, cell2, cell3];
    let latestCoords: TableCoordinates | undefined;

    const proto = definePrototype({
      name: 'table-root-fr4',
      setup(def) {
        def.anatomy.claim(family, { role: 'root' });
        const inspect = def.action<[number], void>('inspect', (run, cellIndex) => {
          latestCoords = run.anatomy.order.tableCell(
            family,
            {
              rowRole: 'row',
              cellRole: 'cell',
              rowIdState: 'rowId',
              rowSpanState: 'rowSpan',
              columnSpanState: 'colSpan',
            },
            cellIndex
          );
        });
        def.expose.action('inspect', inspect);
        return (r) => r.el('div', {}, [r.slot()]);
      },
    });

    const mounted = createTestHarness({
      getParts: (role) => (role === 'row' ? rows : role === 'cell' ? cells : []),
    }).mount(proto);

    // c1 on row-1 (2x1), c2 on row-1 (1x2), c3 on row-2 (1x1 -> pushed to col 2!)
    mounted.callAction('inspect', 2);
    expect(latestCoords).toEqual({
      valid: true,
      rowCount: 2,
      columnCount: 3,
      rowIndex: 2,
      columnIndex: 2,
      rowSpan: 1,
      columnSpan: 1,
    });

    // Span overflow beyond rowCount (row-2 with rowSpan=2 in 2-row table) -> valid: false
    spanState.c3RowSpan = 2;
    mounted.callAction('inspect', 2);
    expect(latestCoords!.valid).toBe(false);

    // Fix c3 span and delete row2 -> c3 becomes orphan cell -> valid: false
    spanState.c3RowSpan = 1;
    rows = [row1];
    mounted.callAction('inspect', 2);
    expect(latestCoords!.valid).toBe(false);
  });

  it('queries mixed header and data cells in domain order while retaining the primary role index', () => {
    const family = createAnatomyFamily('mixed-table', {
      roles: {
        root: {},
        row: {},
        cell: { states: { rowId: 'string', rowSpan: 'number', colSpan: 'number' } },
        headerCell: { states: { rowId: 'string', rowSpan: 'number', colSpan: 'number' } },
        wrong: { states: { rowId: 'string', rowSpan: 'string', colSpan: 'number' } },
      },
    });
    const row1 = createPartView('row-1', 'row', {});
    const row2 = createPartView('row-2', 'row', {});
    let headerSpan = 2;
    const cell = (id: string, role: string, rowId: string, span: () => number, colSpan: number) =>
      createPartView(id, role, {
        rowId: { get: () => rowId },
        rowSpan: { get: span },
        colSpan: { get: () => colSpan },
      });
    const header = cell('h', 'headerCell', 'row-1', () => headerSpan, 2);
    const data1 = cell('d1', 'cell', 'row-1', () => 1, 1);
    const data2 = cell('d2', 'cell', 'row-2', () => 1, 1);
    let parts = [row1, header, data1, row2, data2];
    let result: TableCoordinates | undefined;
    const proto = definePrototype({
      name: 'mixed-grid-probe',
      setup(def) {
        def.anatomy.claim(family, { role: 'root' });
        const inspect = def.action<[string, number], void>('inspect', (run, role, index) => {
          result = run.anatomy.order.tableCell(
            family,
            {
              rowRole: 'row',
              cellRole: 'cell',
              rowIdState: 'rowId',
              rowSpanState: 'rowSpan',
              columnSpanState: 'colSpan',
              ...(role === '' ? {} : { additionalCellRole: role as 'headerCell' }),
            },
            index
          );
        });
        def.expose.action('inspect', inspect);
        return (r) => r.el('div', {}, [r.slot()]);
      },
    });
    const mounted = createTestHarness({
      getParts: (role) => parts.filter((part) => part.role === role),
      getAllParts: () => parts,
    }).mount(proto);
    // Header occupies columns 1 and 2 across both rows. Primary index 1 is the
    // second data cell, not the second cell in the union.
    mounted.callAction('inspect', '', 1);
    expect(result).toMatchObject({ valid: true, columnCount: 1, columnIndex: 1 });
    mounted.callAction('inspect', 'headerCell', 1);
    expect(result).toEqual({
      valid: true,
      rowCount: 2,
      columnCount: 3,
      rowIndex: 2,
      columnIndex: 3,
      rowSpan: 1,
      columnSpan: 1,
    });

    // Move the header after data1, without changing either role's order.
    parts = [row1, data1, header, row2, data2];
    mounted.callAction('inspect', 'headerCell', 1);
    expect(result).toMatchObject({ valid: true, columnCount: 3, columnIndex: 1 });
    mounted.callAction('inspect', 'headerCell', 0);
    expect(result).toMatchObject({ valid: true, rowIndex: 1, columnIndex: 1 });

    headerSpan = 3;
    mounted.callAction('inspect', 'headerCell', 1);
    expect(result?.valid).toBe(false);
    headerSpan = 2;
    for (const role of ['cell', 'row', 'missing', 'wrong']) {
      expect(() => mounted.callAction('inspect', role, 1)).toThrow(TypeError);
    }
    for (const index of [-1, 0.5, 2]) {
      expect(() => mounted.callAction('inspect', 'headerCell', index)).toThrow(RangeError);
    }
  });

  it('wires def.view.hitParticipation to hit-participation facade and cleans up on update/unmount', () => {
    const hitRegions: Array<{ mode: string; disposed: boolean }> = [];
    const proto = definePrototype({
      name: 'hit-surface-fr4',
      setup(def) {
        const mode = def.state.define<HitParticipationMode>('mode', {
          initialize: () => 'passthrough',
        });
        def.view.hitParticipation({ mode });
        const setMode = def.action<[HitParticipationMode], void>('setMode', (run, next) => {
          run.set(mode, next);
        });
        def.expose.action('setMode', setMode);
        return (r) => r.el('div');
      },
    });

    const mounted = createTestHarness({
      facades: {
        'hit-participation': {
          getHitParticipation() {
            return {
              registerSelfRegion(config: { mode: string }) {
                const entry = { mode: config.mode, disposed: false };
                hitRegions.push(entry);
                return () => {
                  entry.disposed = true;
                };
              },
            };
          },
        },
      },
    }).mount(proto);

    expect(hitRegions).toEqual([{ mode: 'passthrough', disposed: false }]);

    mounted.callAction('setMode', 'participating');
    expect(hitRegions).toEqual([
      { mode: 'passthrough', disposed: true },
      { mode: 'participating', disposed: false },
    ]);

    mounted.callAction('setMode', 'disabled');
    expect(hitRegions).toEqual([
      { mode: 'passthrough', disposed: true },
      { mode: 'participating', disposed: true },
      { mode: 'disabled', disposed: false },
    ]);

    mounted.unmount();
    expect(hitRegions.every((r) => r.disposed)).toBe(true);
  });

  it('applies hitParticipation options and exposes configure/registerSelfRegion with idempotent disposers', () => {
    const configurePatches: Array<Record<string, unknown>> = [];
    const regions: Array<{ config: Record<string, unknown>; disposed: boolean }> = [];
    const proto = definePrototype({
      name: 'hit-surface-options',
      setup(def) {
        const mode = def.state.define<HitParticipationMode>('mode', {
          initialize: () => 'disabled',
        });
        const hit = def.view.hitParticipation({
          mode,
          role: 'mask',
          meta: { overlayKind: 'mask' },
          staticHitInset: { top: { value: 4, unit: 'px' } },
          debugLabel: 'mask-debug',
        });
        hit.configure({
          mode: 'passthrough',
          meta: { extra: true },
          staticHitInset: null,
          debugLabel: 'mask-debug-2',
        });
        const register = def.action('register', () => {
          const dispose = hit.registerSelfRegion({
            role: 'custom',
            mode: 'participating',
            meta: { custom: 1 },
          });
          dispose();
          dispose();
        });
        def.expose.action('register', register);
        return (r) => r.el('div');
      },
    });

    const mounted = createTestHarness({
      facades: {
        'hit-participation': {
          getHitParticipation() {
            return {
              configure(patch: Record<string, unknown>) {
                configurePatches.push(patch);
              },
              registerSelfRegion(config: Record<string, unknown>) {
                const entry = { config, disposed: false };
                regions.push(entry);
                return () => {
                  entry.disposed = true;
                };
              },
            };
          },
        },
      },
    }).mount(proto);

    expect(configurePatches[0]).toEqual({
      debugLabel: 'mask-debug',
      meta: { overlayKind: 'mask' },
      staticHitInset: { top: { value: 4, unit: 'px' } },
    });
    expect(configurePatches[1]).toEqual({
      mode: 'passthrough',
      staticHitInset: null,
      debugLabel: 'mask-debug-2',
      meta: { extra: true },
    });
    expect(regions[0]!.config).toEqual({
      mode: 'passthrough',
      role: 'mask',
      meta: { overlayKind: 'mask', extra: true },
    });

    mounted.callAction('register');
    expect(regions[1]!.config).toEqual({
      role: 'custom',
      mode: 'participating',
      meta: { custom: 1 },
    });
    expect(regions[1]!.disposed).toBe(true);

    mounted.unmount();
    expect(regions[0]!.disposed).toBe(true);
  });

  it('fails closed on negative cases: invalid hitParticipation mode, out-of-setup calls, expired-segment part leak, and bad indices', () => {
    // 1. Invalid static hitParticipation mode
    expect(() => {
      const bad = definePrototype({
        name: 'bad-hit-mode',
        setup(def) {
          def.view.hitParticipation({ mode: 'blocked' as HitParticipationMode });
          return (r) => r.el('div');
        },
      });
      createTestHarness().mount(bad);
    }).toThrow(/invalid view\.hitParticipation mode/);

    // 2. Out-of-setup call to def.view.hitParticipation
    let leakedView: { hitParticipation(opts: { mode: HitParticipationMode }): void } | undefined;
    const leakSetup = definePrototype({
      name: 'leak-setup-view',
      setup(def) {
        leakedView = def.view;
        return (r) => r.el('div');
      },
    });
    createTestHarness().mount(leakSetup);
    expect(() => leakedView!.hitParticipation({ mode: 'passthrough' })).toThrow(
      /view\.hitParticipation requires setup/
    );

    // 3. Cross-owner / expired-segment PartView and OrderedParts leak + bad step/tableCell indices
    const family = createAnatomyFamily('leak-fam', {
      roles: {
        root: {},
        item: { states: { label: 'string' } },
      },
    });
    const itemPart = createPartView('item-1', 'item', { label: { get: () => 'Alpha' } });

    let leakedParts: OrderedParts<{ states: { label: 'string' } }> | undefined;
    let leakedPart: PartView<{ states: { label: 'string' } }> | undefined;
    const leakProto = definePrototype({
      name: 'leak-parts',
      setup(def) {
        def.anatomy.claim(family, { role: 'root' });
        const capture = def.action('capture', (run) => {
          leakedParts = run.anatomy.order.partsOf(family, 'item');
          leakedPart = leakedParts.at(0);
        });
        const badStep = def.action('badStep', (run) => {
          run.anatomy.order.partsOf(family, 'item').step(0.5, 1);
        });
        const badTable = def.action('badTable', (run) => {
          run.anatomy.order.tableCell(
            family,
            { rowRole: 'root', cellRole: 'item', rowIdState: 'label' },
            99
          );
        });
        def.expose.action('capture', capture);
        def.expose.action('badStep', badStep);
        def.expose.action('badTable', badTable);
        return (r) => r.el('div');
      },
    });

    const mounted = createTestHarness({
      getParts: (role) => (role === 'item' ? [itemPart] : []),
    }).mount(leakProto);

    mounted.callAction('capture');
    expect(() => leakedParts!.indexOfId('x')).toThrow(/expired action segment/);
    expect(() => leakedParts!.step(0, 1)).toThrow(/expired action segment/);
    expect(() => leakedParts!.matchPrefix('label', 'a')).toThrow(/expired action segment/);
    expect(() => leakedPart!.id()).toThrow(/expired action segment/);
    expect(() => leakedPart!.get('label')).toThrow(/expired action segment/);

    // 4. Non-integer step index & out-of-bounds tableCell index fail closed
    expect(() => mounted.callAction('badStep')).toThrow(RangeError);
    expect(() => mounted.callAction('badTable')).toThrow(RangeError);
  });
});
