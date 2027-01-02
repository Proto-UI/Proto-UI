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
import { tableRoot } from '../src/table';
import { AdaptToWebComponent, setElementProps } from '@proto.ui/adapter-web-component';
import {
  dataTableRoot,
  dataTableRow,
  dataTableCell,
  dataTableHeader,
  dataTableHeaderRow,
  dataView,
  DATA_TABLE_CONTEXT,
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
