import { afterEach, expect, it } from 'vitest';
import { createScopedExposesReader } from '@proto.ui/adapter-base';
import { createRuntimeSession } from '@proto.ui/runtime';
import { defineAsHook, definePrototype } from '@proto.ui/core';
import { asCollection } from '@proto.ui/hooks';
import {
  ANATOMY_INSTANCE_TOKEN_CAP,
  ANATOMY_PARENT_CAP,
  ANATOMY_GET_PROTO_CAP,
  ANATOMY_ROOT_TARGET_CAP,
} from '@proto.ui/module-anatomy';
import { CONTEXT_INSTANCE_TOKEN_CAP, CONTEXT_PARENT_CAP } from '@proto.ui/module-context';
import { EVENT_ROOT_TARGET_CAP, EVENT_GLOBAL_TARGET_CAP } from '@proto.ui/module-event';
import { EXPOSE_EVENT_SINK_CAP } from '@proto.ui/module-expose-event';
import {
  AS_TRIGGER_INSTANCE_CAP,
  AS_TRIGGER_PARENT_CAP,
  AS_TRIGGER_GET_PROTO_CAP,
} from '@proto.ui/module-as-trigger';
import { EXPOSES_RECORD_SINK_CAP } from '@proto.ui/module-expose-state';
import type { ExposePort } from '@proto.ui/module-expose';
import { tableRoot, tableRow } from '../src/table';
import { dataViewWithPageIndex } from '../src/data-table/model';
import * as publicDataTable from '../src/data-table';
import { AdaptToWebComponent, setElementProps } from '@proto.ui/adapter-web-component';
import {
  dataTableRoot,
  dataTableRow,
  dataTableCell,
  dataTableHeader,
  dataTableHeaderRow,
  dataView,
  DATA_TABLE_CONTEXT,
  DATA_TABLE_ROW_CONTEXT,
  DATA_TABLE_FAMILY,
  type DataRecord,
} from '../src/data-table';
for (const p of [dataTableRoot, dataTableRow, dataTableCell, dataTableHeader, dataTableHeaderRow])
  AdaptToWebComponent(p, { registerAs: `recipe-${p.name}` });
const flush = async () => {
  for (let i = 0; i < 32; i++) await Promise.resolve();
};
const rows = [
  { id: 'a', name: 'Alpha', state: 'ready' },
  { id: 'b', name: 'Beta', state: 'busy' },
  { id: 'c', name: 'Gamma', state: 'ready' },
];
const create = (part: string, props: object = {}) => {
  const element = document.createElement(`recipe-base-data-table-${part}`) as any;
  setElementProps(element, props);
  return element;
};
afterEach(async () => {
  document.body.replaceChildren();
  await flush();
});
async function fixture(props = {}) {
  const root = create('root', { rows, pageSize: 2, ...props });
  const head = create('header-row');
  const headers = ['name', 'state'].map((headerKey) => {
    const node = create('header', { headerKey });
    node.textContent = headerKey;
    return node;
  });
  head.append(...headers);
  const body = [0, 1].map((index) => {
    const row = create('row', { index });
    row.append(
      ...['name', 'state'].map((columnKey) => create('cell', { columnKey, headers: [columnKey] }))
    );
    return row;
  });
  root.append(head, ...body);
  document.body.append(root);
  await flush();
  return { root, headers, body };
}
it('combines column and global filters before pagination', () => {
  expect(
    dataView(rows, {
      filter: 'a',
      columnFilters: { state: ' READY ' },
      pageSize: 1,
      page: 1,
    }).rows.map((row) => row.id)
  ).toEqual(['c']);
  expect(
    dataView(rows, { columnFilters: { state: 'ready', name: 'alpha' } }).rows.map((row) => row.id)
  ).toEqual(['a']);
  expect(dataView(rows, { columnFilters: { absent: 'x' } }).rows).toEqual([]);
});
it('selects the current page once, preserves off-page selection, and derives mixed state', async () => {
  const { root, body } = await fixture({ defaultSelectedKeys: ['c', 'a'] });
  const changes: unknown[] = [];
  root.addEventListener('selectionChange', (e: CustomEvent) => changes.push(e.detail));
  expect(root.getExposes().pageSelection.get()).toBe('some');
  expect(root.getExposes().requestPageSelection(true)).toBe(true);
  await flush();
  expect(changes).toEqual([{ selectedKeys: ['c', 'a', 'b'] }]);
  expect(root.getExposes().pageSelection.get()).toBe('all');
  expect(body.every((row) => row.getExposes().selected.get())).toBe(true);
  expect(root.getExposes().requestPageSelection(true)).toBe(false);
  expect(root.getExposes().requestPageSelection()).toBe(true);
  await flush();
  expect(root.getExposes().getSelectedKeys()).toEqual(['c']);
  expect(root.getExposes().pageSelection.get()).toBe('none');
  root.getExposes().requestPage(1);
  await flush();
  expect(root.getExposes().pageSelection.get()).toBe('all');
});
it('keeps empty body slots hidden and restores their identity on page changes', async () => {
  const { root, body } = await fixture();
  expect(body[1].getExposes().rowKey.get()).toBe('b');
  expect(body[1].getAttribute('aria-hidden')).toBe('false');
  expect(root.getExposes().requestPage(1)).toBe(true);
  await flush();
  expect(body[0].getExposes().rowKey.get()).toBe('c');
  expect(body[1].getExposes().rowKey.get()).toBe('');
  expect(body[1].getAttribute('aria-hidden')).toBe('true');
  expect(body[1].tabIndex).toBe(-1);
  expect(root.getExposes().requestPage(0)).toBe(true);
  await flush();
  expect(body[1].getExposes().rowKey.get()).toBe('b');
  expect(body[1].getAttribute('aria-hidden')).toBe('false');
});

it('keeps page selection controlled, readOnly and empty-page requests bounded', async () => {
  const { root, body } = await fixture({ selectedKeys: [] });
  const changes: unknown[] = [];
  root.addEventListener('selectionChange', (e: CustomEvent) => changes.push(e.detail));
  expect(root.getExposes().requestPageSelection(true)).toBe(true);
  await flush();
  expect(changes).toEqual([{ selectedKeys: ['a', 'b'] }]);
  expect(root.getExposes().pageSelection.get()).toBe('none');
  expect(body.every((row) => !row.getExposes().selected.get())).toBe(true);
  setElementProps(root, { rows, pageSize: 2, selectedKeys: ['a', 'b'], readOnly: true });
  await flush();
  expect(root.getExposes().requestPageSelection(false)).toBe(false);
  setElementProps(root, { rows, pageSize: 2, filter: 'absent' });
  await flush();
  expect(root.getExposes().requestPageSelection(true)).toBe(false);
});
it('hides columns while retaining logical coordinates, authored children and instance identity', async () => {
  const { root, headers, body } = await fixture();
  expect(root.getExposes().getStructure()).toMatchObject({ valid: true, columnCount: 2 });
  const relation = body[0].children[1].getAttribute('aria-labelledby');
  setElementProps(root, { rows, pageSize: 2, columnVisibility: { state: false } });
  await flush();
  expect(headers[1].getAttribute('aria-hidden')).toBe('true');
  expect(headers[1].getAttribute('data-pui-style')).toContain('hidden');
  expect(headers[1].tabIndex).toBe(-1);
  const cell = body[0].children[1];
  expect(cell.getAttribute('aria-hidden')).toBe('true');
  expect(cell.getAttribute('data-pui-style')).toContain('hidden');
  expect(cell.getAttribute('aria-labelledby')).toBe(relation);
  expect(relation.split(' ')).toContain(headers[1].id);
  expect(root.getExposes().getStructure()).toMatchObject({ valid: true, columnCount: 2 });
  expect(cell.textContent).toBe('ready');
  setElementProps(root, { rows, pageSize: 2, columnVisibility: { state: true } });
  await flush();
  expect(root.getExposes().getStructure()).toMatchObject({ valid: true, columnCount: 2 });
  expect(body[0].children[1]).toBe(cell);
  expect(headers[1].getAttribute('aria-hidden')).toBe('false');
  expect(body[0].textContent).toBe('Alphaready');
});
it('updates same-key record replacements and retains authored custom-cell children', async () => {
  const { root, body } = await fixture();
  const cell = body[0].children[0];
  const custom = document.createElement('strong');
  custom.textContent = 'Application label';
  setElementProps(cell, { columnKey: 'name', headers: ['name'], renderValue: false });
  cell.append(custom);
  await flush();
  expect(cell.textContent).toBe('Application label');
  setElementProps(root, { rows: [{ ...rows[0], name: 'Changed' }, ...rows.slice(1)], pageSize: 2 });
  await flush();
  expect(cell.getExposes().displayValue.get()).toBe('Changed');
  expect(cell.contains(custom)).toBe(true);
  expect(body[0].children[1].textContent).toBe('ready');
});
it('prevents focused header Space scrolling and delivers exactly one portable activation', async () => {
  const { root, headers } = await fixture();
  const changes: unknown[] = [];
  root.addEventListener('sortChange', (e: CustomEvent) => changes.push(e.detail));
  headers[0].focus();
  await flush();
  const down = new KeyboardEvent('keydown', { key: ' ', bubbles: true, cancelable: true });
  headers[0].dispatchEvent(down);
  headers[0].dispatchEvent(new KeyboardEvent('keyup', { key: ' ', bubbles: true }));
  await flush();
  expect(down.defaultPrevented).toBe(true);
  expect(changes).toEqual([{ sortKey: 'name', sortDirection: 'ascending' }]);
  expect(headers[0].getAttribute('data-pui-a11y-actions')).toBe('activate');
});
it('keeps row activation exact-once, refuses controlled selection and leaves readOnly Space unclaimed', async () => {
  const { root, body } = await fixture({ selectedKeys: [] });
  const changes: unknown[] = [];
  root.addEventListener('selectionChange', (event: CustomEvent) => changes.push(event.detail));
  const row = body[0];
  row.focus();
  await flush();
  for (const key of ['Enter', ' ']) {
    const before = changes.length;
    const down = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true });
    row.dispatchEvent(down);
    row.dispatchEvent(new KeyboardEvent('keyup', { key, bubbles: true }));
    await flush();
    expect(changes).toHaveLength(before + 1);
    expect(changes.at(-1)).toEqual({ selectedKeys: ['a'] });
    if (key === ' ') expect(down.defaultPrevented).toBe(true);
    expect(root.getExposes().getSelectedKeys()).toEqual([]);
  }
  expect(row.getAttribute('data-pui-a11y-actions')).toBe('activate');
  setElementProps(root, { rows, selectedKeys: [], readOnly: true });
  await flush();
  const down = new KeyboardEvent('keydown', { key: ' ', bubbles: true, cancelable: true });
  row.dispatchEvent(down);
  row.dispatchEvent(new KeyboardEvent('keyup', { key: ' ', bubbles: true }));
  await flush();
  expect(down.defaultPrevented).toBe(false);
  expect(changes).toHaveLength(2);
});
it('keeps the accepted request before subscriber retirement and rejects retained requests afterwards', async () => {
  const { root } = await fixture();
  const changes: unknown[] = [];
  root.addEventListener('selectionChange', (event: CustomEvent) => changes.push(event.detail));
  const api = root.getExposes();
  const state = api.pageSelection;
  const unsubscribe = state.subscribe(() => root.remove());
  api.requestPageSelection(true);
  await flush();
  unsubscribe();
  expect(root.isConnected).toBe(false);
  // External state notifications follow the accepted callback transaction;
  // DOM removal requested by that observer does not retroactively cancel it.
  expect(changes).toEqual([{ selectedKeys: ['a', 'b'] }]);
  expect(() => api.requestPageSelection(false)).toThrow(/terminal disposal/);
  expect(changes).toHaveLength(1);
});

function dataTableRuntime() {
  const parents = new Map<HTMLElement, HTMLElement | null>();
  const protos = new Map<HTMLElement, any>();
  function make(proto: any, parent: HTMLElement | null, props: object = {}) {
    const target = document.createElement('div');
    parents.set(target, parent);
    protos.set(target, proto);
    let record: Record<string, unknown> = {};
    const session = createRuntimeSession(proto, {
      prototypeName: proto.name,
      getRawProps: () => props,
      schedule: (task) => task(),
      scheduleDelay: (ms, task) => {
        const id = setTimeout(task, ms);
        return { cancel: () => clearTimeout(id) };
      },
      commit: (_children, signal) => signal?.done(),
      onRuntimeReady(wiring) {
        wiring.attach('anatomy', [
          [ANATOMY_INSTANCE_TOKEN_CAP, target],
          [ANATOMY_PARENT_CAP, (t: HTMLElement) => parents.get(t) ?? null],
          [ANATOMY_GET_PROTO_CAP, (t: HTMLElement) => protos.get(t)],
          [ANATOMY_ROOT_TARGET_CAP, (t: HTMLElement) => t],
        ]);
        wiring.attach('context', [
          [CONTEXT_INSTANCE_TOKEN_CAP, target],
          [CONTEXT_PARENT_CAP, (t: HTMLElement) => parents.get(t) ?? null],
        ]);
        wiring.attach('event', [
          [EVENT_ROOT_TARGET_CAP, () => target],
          [EVENT_GLOBAL_TARGET_CAP, () => target],
        ]);
        wiring.attach('as-trigger', [
          [AS_TRIGGER_INSTANCE_CAP, target],
          [AS_TRIGGER_PARENT_CAP, (t: HTMLElement) => parents.get(t) ?? null],
          [AS_TRIGGER_GET_PROTO_CAP, (t: HTMLElement) => protos.get(t)],
        ]);
        wiring.attach('expose-state', [
          [EXPOSES_RECORD_SINK_CAP, (v: Record<string, unknown>) => (record = v)],
        ]);
        wiring.attach('expose-event', [[EXPOSE_EVENT_SINK_CAP, () => {}]]);
      },
    });
    const reader = createScopedExposesReader(() => session.invokeInCallbackScope);
    return {
      session,
      target,
      exposes: () => reader.read(record) as any,
    };
  }
  return make;
}

function watchRowSnapshots(session: ReturnType<typeof createRuntimeSession>) {
  const port = session.caps.getPort<ExposePort>('expose')!;
  const originalGet = port.get;
  const stats = { calls: 0, records: 0 };
  // Observe actual anatomy calls to the Root's public snapshot implementation;
  // explicit app snapshot reads do not cross this owner lookup.
  port.get = (name) => {
    const original = originalGet(name);
    if (name !== 'getRows' || typeof original !== 'function') return original;
    return (...args: unknown[]) => {
      const result = original(...args) as DataRecord[];
      stats.calls++;
      stats.records += result.length;
      return result;
    };
  };
  return stats;
}

it.each([1000, 10000])(
  'does not copy the %i-record page for every Row lookup',
  async (pageSize) => {
    const make = dataTableRuntime();
    const records = Array.from({ length: pageSize + 3 }, (_, index) => ({
      id: 'row-' + index,
      rank: pageSize + 3 - index,
    }));
    const root = make(dataTableRoot, null, { rows: records, pageSize });
    const body = [0, 1, 2, 3, 4, 5, 6, 7].map((index) =>
      make(dataTableRow, root.target, { index })
    );
    try {
      await root.session.mount();
      const stats = watchRowSnapshots(root.session);
      for (const row of body) await row.session.mount();
      const api = root.exposes();
      const readKeys = () => body.map((row) => row.exposes().rowKey.get());
      expect(readKeys()).toEqual(records.slice(0, 8).map((row) => row.id));
      const initial = api.getRows();
      initial[0].id = 'external mutation';
      expect(api.getRows()[0].id).toBe('row-0');
      expect(api.requestSort('rank')).toBe(true);
      expect(readKeys()).toEqual(
        records
          .slice(-8)
          .reverse()
          .map((row) => row.id)
      );
      expect(api.requestSelection(records.at(-1)!.id)).toBe(true);
      expect(body[0].exposes().selected.get()).toBe(true);
      expect(api.requestPage(1)).toBe(true);
      expect(readKeys()).toEqual(['row-2', 'row-1', 'row-0', '', '', '', '', '']);
      expect(body.every((row) => !row.exposes().selected.get())).toBe(true);
      expect(api.getSelectedKeys()).toEqual([records.at(-1)!.id]);
      expect(api.getRows().map((row: DataRecord) => row.id)).toEqual(['row-2', 'row-1', 'row-0']);
      expect(api).not.toHaveProperty('__collectionRowKeyAt');
      console.log('DATA_TABLE_ROW_LOOKUP_COPIES', pageSize, stats.calls, stats.records);
      expect(stats).toEqual({ calls: 0, records: 0 });
    } finally {
      for (const row of [...body].reverse()) await row.session.dispose();
      await root.session.dispose();
    }
  }
);

it('retains the getRows-only contract when the owning Root is application-defined', async () => {
  let snapshotCalls = 0;
  const structure = defineAsHook({
    name: 'data-table-custom-structure-root',
    setup: tableRoot.setup,
  });
  const custom = definePrototype({
    name: 'data-table-custom-root',
    setup(def: any) {
      structure();
      def.anatomy.claim(DATA_TABLE_FAMILY, { role: 'root' });
      asCollection().configure({ family: DATA_TABLE_FAMILY, itemRole: 'row' });
      def.context.provide(DATA_TABLE_CONTEXT, {
        revision: 0,
        sortKey: '',
        sortDirection: 'none',
        selectedKeys: ['custom'],
        disabled: false,
        readOnly: false,
        page: 0,
        pageCount: 1,
        columnVisibility: {},
      });
      def.expose.method('getRows', () => {
        snapshotCalls++;
        return [{ id: 'custom' }];
      });
    },
  });
  const make = dataTableRuntime();
  const root = make(custom, null);
  const body = [0, -1, 1, 0.5].map((index) => make(dataTableRow, root.target, { index }));
  try {
    await root.session.mount();
    for (const row of body) await row.session.mount();
    expect(body.map((row) => row.exposes().rowKey.get())).toEqual(['custom', '', '', 'custom']);
    expect(body.map((row) => row.exposes().selected.get())).toEqual([true, false, false, true]);
    expect(snapshotCalls).toBeGreaterThanOrEqual(body.length);
  } finally {
    for (const row of [...body].reverse()) await row.session.dispose();
    await root.session.dispose();
  }
});

it.each([1000, 10000])(
  'avoids actual getRecord full scans on the last page of %i rows',
  async (count) => {
    const make = dataTableRuntime();
    const records = Array.from({ length: count }, (_, index) => ({
      id: 'row-' + index,
      name: 'Name ' + index,
      rank: index,
    }));
    const next = records.map((row) => ({
      ...row,
      name: row.name + ' updated',
      rank: row.rank + 100,
    }));
    const props = { rows: records, pageSize: 8, defaultPage: count / 8 - 1 };
    const root = make(dataTableRoot, null, props);
    const items: ReturnType<typeof make>[] = [];
    const stats = { calls: 0, comparisons: 0 };
    let inside = 0;
    const originalFind = Array.prototype.find;
    Array.prototype.find = function (this: unknown[], predicate: any, thisArg?: any) {
      if (inside === 0 || (this !== records && this !== next))
        return originalFind.call(this, predicate, thisArg);
      return originalFind.call(this, function (row, index, arr) {
        stats.comparisons++;
        return Reflect.apply(predicate, thisArg, [row, index, arr]);
      });
    } as typeof Array.prototype.find;
    try {
      await root.session.mount();
      const port = root.session.caps.getPort<ExposePort>('expose')!;
      const oldGet = port.get;
      port.get = (key) => {
        const action = oldGet(key);
        if (
          (key !== 'getRecord' && key !== '__collectionRecordForRow') ||
          typeof action !== 'function'
        )
          return action;
        return (...args: unknown[]) => {
          stats.calls++;
          inside++;
          try {
            return action(...args);
          } finally {
            inside--;
          }
        };
      };
      const page = Array.from({ length: 8 }, (_, index) => {
        const row = make(dataTableRow, root.target, { index });
        items.push(row);
        const name = make(dataTableCell, row.target, { columnKey: 'name' });
        const rank = make(dataTableCell, row.target, { columnKey: 'rank' });
        items.push(name, rank);
        return { row, name, rank };
      });
      for (const item of items) await item.session.mount();
      const read = () =>
        page.map(({ row, name, rank }) => [
          row.exposes().rowKey.get(),
          name.exposes().displayValue.get(),
          rank.exposes().displayValue.get(),
        ]);
      const expected = (rs: typeof records) =>
        rs.slice(-8).map((r) => [r.id, r.name, String(r.rank)]);
      expect(read()).toEqual(expected(records));
      const api = root.exposes();
      expect(api.getRecord('row-0')).toMatchObject({ id: 'row-0', name: 'Name 0' });
      stats.calls = stats.comparisons = 0;
      expect(api.requestSelection(records.at(-1)!.id)).toBe(true);
      expect(read()).toEqual(expected(records));
      expect(page.at(-1)!.row.exposes().selected.get()).toBe(true);
      console.log('DATA_TABLE_CELL_SELECTION', count, stats.calls, stats.comparisons);
      expect(stats.calls).toBeGreaterThanOrEqual(16);
      const selectionStats = { ...stats };
      stats.calls = stats.comparisons = 0;
      root.session.controller.applyRawProps({ ...props, rows: next });
      root.session.controller.update();
      expect(read()).toEqual(expected(next));
      expect(api.getRecord('row-0')).toMatchObject({ id: 'row-0', name: 'Name 0 updated' });
      console.log('DATA_TABLE_CELL_SAME_KEY_UPDATE', count, stats.calls, stats.comparisons);
      expect(stats.calls).toBeGreaterThanOrEqual(16);
      const replacementStats = { ...stats };
      expect(api).not.toHaveProperty('__collectionRecordForRow');
      expect(Object.keys(dataView(records, { pageSize: 8 }))).toEqual([
        'rows',
        'filteredCount',
        'pageCount',
        'page',
      ]);

      // Existing shallow prop snapshots expose the actual current raw row. The
      // replacement below reuses the same rows array and has no Root publication.
      const last = page.at(-1)!;
      const id = next.at(-1)!.id;
      const inPlace = { ...next.at(-1)!, name: 'raw replacement', rank: 777 };
      next[count - 1] = inPlace;
      const rawRecord = () => {
        const raw = port.getAll();
        const lookup = (raw.__collectionRecordForRow ?? raw.getRecord) as (
          id: string
        ) => DataRecord | null;
        let selected: DataRecord | null = null;
        root.session.invokeInCallbackScope(() => {
          selected = lookup(id);
        });
        return selected;
      };
      expect(rawRecord()).toBe(inPlace);
      const rawPublic = () => {
        let selected: DataRecord | null = null;
        root.session.invokeInCallbackScope(() => {
          selected = (port.getAll().getRecord as (id: string) => DataRecord | null)(id);
        });
        return selected;
      };
      expect(rawPublic()).toBe(inPlace);
      last.name.session.controller.applyRawProps({ columnKey: 'rank' });
      last.name.session.controller.update();
      expect(last.name.exposes().displayValue.get()).toBe('777');
      last.name.session.controller.applyRawProps({ columnKey: 'name' });
      last.name.session.controller.update();
      expect(last.name.exposes().displayValue.get()).toBe('raw replacement');
      // Reordering the same array invalidates the old source ordinal, not the
      // logical Row key. A lookup must fall back to the original authoritative scan.
      [next[count - 1], next[count - 2]] = [next[count - 2]!, next[count - 1]!];
      expect(rawRecord()).toBe(inPlace);
      expect(rawPublic()).toBe(inPlace);
      last.name.session.controller.applyRawProps({ columnKey: 'rank' });
      last.name.session.controller.update();
      expect(last.name.exposes().displayValue.get()).toBe('777');

      expect(selectionStats.comparisons).toBe(0);
      expect(replacementStats.comparisons).toBe(0);
    } finally {
      Array.prototype.find = originalFind;
      for (const item of [...items].reverse()) await item.session.dispose();
      await root.session.dispose();
    }
  }
);

it('keeps custom getRecord authoritative instead of reading the getRows snapshot', async () => {
  let recordCalls = 0;
  const behavior = defineAsHook({
    name: 'custom-data-cell-structure-root',
    setup: tableRoot.setup,
  });
  const custom = definePrototype({
    name: 'custom-data-cell-root',
    setup(def: any) {
      behavior();
      def.anatomy.claim(DATA_TABLE_FAMILY, { role: 'root' });
      asCollection().configure({ family: DATA_TABLE_FAMILY, itemRole: 'row' });
      def.context.provide(DATA_TABLE_CONTEXT, {
        revision: 0,
        sortKey: '',
        sortDirection: 'none',
        selectedKeys: [],
        disabled: false,
        readOnly: false,
        page: 0,
        pageCount: 1,
        columnVisibility: {},
      });
      def.expose.method('getRows', () => [{ id: 'custom', name: 'snapshot' }]);
      def.expose.method('getRecord', (id: string) => {
        recordCalls++;
        return { id, name: 'authoritative' };
      });
    },
  });
  const make = dataTableRuntime();
  const root = make(custom, null),
    row = make(dataTableRow, root.target),
    cell = make(dataTableCell, row.target, { columnKey: 'name' });
  try {
    for (const x of [root, row, cell]) await x.session.mount();
    expect(row.exposes().rowKey.get()).toBe('custom');
    expect(cell.exposes().displayValue.get()).toBe('authoritative');
    expect(recordCalls).toBeGreaterThan(0);
    console.log('DATA_TABLE_CUSTOM_CELL_RECORD_CALLS', recordCalls);
  } finally {
    for (const x of [cell, row, root]) await x.session.dispose();
  }
});

it('reads the previous logical row through getRecord during an old-page notification', async () => {
  const make = dataTableRuntime();
  const structure = defineAsHook({
    name: 'data-table-sticky-structure-row',
    setup: tableRow.setup,
  });
  // This application-defined row deliberately retains its logical key when
  // the Root publishes a different page, as can happen before a Row callback.
  const sticky = definePrototype({
    name: 'data-table-sticky-row',
    setup(def: any) {
      structure();
      def.anatomy.claim(DATA_TABLE_FAMILY, { role: 'row' });
      def.context.provide(DATA_TABLE_ROW_CONTEXT, { rowKey: 'a' });
    },
  });
  const records = [
    { id: 'a', name: 'Alpha' },
    { id: 'b', name: 'Beta' },
  ];
  const root = make(dataTableRoot, null, { rows: records, pageSize: 1 });
  const row = make(sticky, root.target),
    cell = make(dataTableCell, row.target, { columnKey: 'name' });
  try {
    for (const item of [root, row, cell]) await item.session.mount();
    expect(cell.exposes().displayValue.get()).toBe('Alpha');
    const api = root.exposes();
    expect(api.requestPage(1)).toBe(true);
    expect(api.getRows().map((r: DataRecord) => r.id)).toEqual(['b']);
    expect(cell.exposes().displayValue.get()).toBe('Alpha');
    expect(api.getRecord('a')).toMatchObject({ id: 'a', name: 'Alpha' });
    const raw = root.session.caps.getPort<ExposePort>('expose')!.getAll();
    let oldPage: DataRecord | null = null;
    root.session.invokeInCallbackScope(() => {
      oldPage = (
        (raw.__collectionRecordForRow ?? raw.getRecord) as (id: string) => DataRecord | null
      )('a');
    });
    expect(oldPage).toBe(records[0]);
  } finally {
    for (const item of [cell, row, root]) await item.session.dispose();
  }
});

it('indexes only actual visible page source ordinals through filtering and stable sorting', () => {
  const source = [
    { id: 'a', rank: 2, kind: 'visible' },
    { id: 'hidden', rank: 0, kind: 'other' },
    { id: 'b', rank: 1, kind: 'visible' },
    { id: 'c', rank: 2, kind: 'visible' },
    { id: 'd', rank: 3, kind: 'visible' },
  ];
  const options = {
    sortKey: 'rank',
    sortDirection: 'ascending' as const,
    columnFilters: { kind: 'visible' },
    pageSize: 2,
    page: 1,
  };
  const indexed = dataViewWithPageIndex(source, options);
  expect(indexed.view).toEqual(dataView(source, options));
  expect(indexed.view.rows.map((row) => row.id)).toEqual(['c', 'd']);
  expect([...indexed.pageIndex]).toEqual([
    ['c', 3],
    ['d', 4],
  ]);
  expect(indexed.view.rows[0]).toBe(source[3]);
  expect(publicDataTable).not.toHaveProperty('dataViewWithPageIndex');
  expect(indexed.pageIndex.size).toBe(indexed.view.rows.length);
  expect(Object.keys(indexed.view)).toEqual(['rows', 'filteredCount', 'pageCount', 'page']);
});
