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
import { loadGenerated as loadModule } from './fixtures/load-generated.mjs';
import { MIXED_TABLE_SOURCE } from './fixtures/mixed-table-grid.mjs';
import { NATIVE_TARGETS, WEB_TARGETS } from '../src/ir.ts';
import { emitTargetSync } from '../src/target-dispatch.ts';
import { assertTrackedNativeGap } from './fixtures/native-gap.mjs';

const require = createRequire(import.meta.url);
const repoRoot = path.resolve(import.meta.dirname, '../../..');

function produce(
  source,
  exportName = 'default',
  publicName = exportName,
  { expectProduced = true } = {}
) {
  const entry = path.join(import.meta.dirname, `__fr4_${publicName}.proto.ts`);
  const program = createProtoProgram({
    rootNames: [entry],
    currentDirectory: repoRoot,
    compilerOptions: { paths: { '@proto.ui/core/authoring': [AUTHORING_DECLARATIONS] } },
    sourceOverrides: { [entry]: source },
  });
  const result = produceComponentIR(program, {
    fileName: entry,
    exportName,
    publicName,
  });
  if (expectProduced) {
    assert.equal(result.status, 'produced', JSON.stringify(result.diagnostics));
    return result.component;
  }
  return result;
}

async function withHappyDom(fn) {
  const win = new Window();
  const keys = [
    'window',
    'document',
    'navigator',
    'HTMLElement',
    'HTMLButtonElement',
    'SVGElement',
    'MathMLElement',
    'Element',
    'Node',
    'MutationObserver',
    'Event',
    'KeyboardEvent',
    'MouseEvent',
    'PointerEvent',
    'FocusEvent',
    'CustomEvent',
    'getComputedStyle',
  ];
  const prev = new Map();
  for (const key of keys) {
    prev.set(key, Object.getOwnPropertyDescriptor(globalThis, key));
    Object.defineProperty(globalThis, key, {
      value: win[key],
      configurable: true,
      writable: true,
    });
  }
  try {
    return await fn(win);
  } finally {
    await win.happyDOM?.close?.();
    for (const [key, desc] of prev.entries()) {
      if (desc) Object.defineProperty(globalThis, key, desc);
      else delete globalThis[key];
    }
  }
}

const MENU_SOURCE = `
import { asAccessible, asFocusable, createAnatomyFamily, definePrototype } from '@proto.ui/core/authoring';

const menuFamily = createAnatomyFamily('MenuFR4', {
  roles: {
    root: {},
    item: {
      states: { label: 'string', disabled: 'boolean' },
      actions: { ping: [] },
      focusSelf: true,
    },
  },
});

export const MenuRoot = definePrototype({
  name: 'menu-root-fr4',
  setup(def) {
    def.anatomy.claim(menuFamily, { role: 'root' });
    const a11y = asAccessible();
    a11y.role('menu');
    const activeId = def.state.define<string>('activeId', { initialize: () => '' });
    const activeLabel = def.state.define<string>('activeLabel', { initialize: () => '' });
    const count = def.state.define<number>('count', { initialize: () => 0 });

    const reconcile = def.action('reconcile', (run) => {
      const enabled = run.anatomy.order.partsOf(menuFamily, 'item').where('disabled', false);
      run.set(count, enabled.length);
      if (enabled.length === 0) {
        run.set(activeId, '');
        run.set(activeLabel, '');
        return;
      }
      const existing = enabled.indexOfId(run.get(activeId));
      if (existing < 0) {
        const first = enabled.at(0);
        run.set(activeId, first.id());
        run.set(activeLabel, first.get('label'));
      }
    });

    const move = def.action<[number, boolean], void>('move', (run, delta, wrap) => {
      const enabled = run.anatomy.order.partsOf(menuFamily, 'item').where('disabled', false);
      if (enabled.length === 0) return;
      const current = enabled.indexOfId(run.get(activeId));
      const next = enabled.step(current, delta, wrap);
      if (next >= 0) {
        const part = enabled.at(next);
        run.set(activeId, part.id());
        run.set(activeLabel, part.get('label'));
        part.call('ping');
      }
    });

    const typeahead = def.action<[string], void>('typeahead', (run, query) => {
      const enabled = run.anatomy.order.partsOf(menuFamily, 'item').where('disabled', false);
      if (enabled.length === 0) return;
      const current = enabled.indexOfId(run.get(activeId));
      const start = current >= 0 ? current + 1 : 0;
      const hit = enabled.matchPrefix('label', query, start);
      if (hit >= 0) {
        const part = enabled.at(hit);
        run.set(activeId, part.id());
        run.set(activeLabel, part.get('label'));
      }
    });

    def.anatomy.subscribeParts(menuFamily, 'item', reconcile);
    def.lifecycle.onCreated(reconcile);
    def.expose.state('activeId', activeId);
    def.expose.state('activeLabel', activeLabel);
    def.expose.state('count', count);
    def.expose.action('reconcile', reconcile);
    def.expose.action('move', move);
    def.expose.action('typeahead', typeahead);
    return (r) => r.el('div', {}, [r.slot()]);
  },
});

export const MenuItem = definePrototype({
  name: 'menu-item-fr4',
  setup(def) {
    def.anatomy.claim(menuFamily, { role: 'item' });
    const props = def.props.define({
      label: { type: 'string', default: '' },
      disabled: { type: 'boolean', default: false },
    });
    const pings = def.state.define<number>('pings', { initialize: () => 0 });
    const selfId = def.state.define<string>('selfId', { initialize: () => '' });
    const focus = asFocusable();
    focus.configure({ disabled: props.disabled });
    const a11y = asAccessible();
    a11y.role('menuitem');
    a11y.state('disabled', props.disabled);
    const syncId = def.action('syncId', (run) => {
      run.set(selfId, run.anatomy.order.idOfSelf(menuFamily));
    });
    const ping = def.action('ping', (run) => {
      run.set(pings, run.get(pings) + 1);
    });
    def.anatomy.subscribeParts(menuFamily, 'item', syncId);
    def.lifecycle.onCreated(syncId);
    def.expose.state('label', props.label);
    def.expose.state('disabled', props.disabled);
    def.expose.state('pings', pings);
    def.expose.state('selfId', selfId);
    def.expose.action('ping', ping);
    def.expose.method('focusSelf', focus.focusSelf);
    return (r) => r.el('button', { tabIndex: -1 }, [r.slot()]);
  },
});

export default definePrototype({
  name: 'menu-shell-fr4',
  setup() {
    return (r) =>
      r.el('div', {}, [
        r.child(MenuRoot, { key: 'root', props: {} }),
        r.child(MenuItem, { key: 'item', props: { label: '', disabled: false } }),
      ]);
  },
});
`;

const LISTBOX_TREE_SOURCE = `
import { asAccessible, asFocusable, createAnatomyFamily, definePrototype } from '@proto.ui/core/authoring';

const treeFamily = createAnatomyFamily('TreeFR4', {
  roles: {
    root: {},
    node: {
      states: { label: 'string', disabled: 'boolean' },
      focusSelf: true,
    },
  },
});

export const TreeRoot = definePrototype({
  name: 'tree-root-fr4',
  setup(def) {
    def.anatomy.claim(treeFamily, { role: 'root' });
    const a11y = asAccessible();
    a11y.role('tree');
    const focusedId = def.state.define<string>('focusedId', { initialize: () => '' });
    const focusedLabel = def.state.define<string>('focusedLabel', { initialize: () => '' });

    const focusNext = def.action<[number, boolean], void>('focusNext', (run, delta, wrap) => {
      const enabled = run.anatomy.order.partsOf(treeFamily, 'node').where('disabled', false);
      if (enabled.length === 0) return;
      const cur = enabled.indexOfId(run.get(focusedId));
      const idx = enabled.step(cur, delta, wrap);
      if (idx >= 0) {
        const target = enabled.at(idx);
        run.set(focusedId, target.id());
        run.set(focusedLabel, target.get('label'));
        target.focusSelf({ reason: 'keyboard' });
      }
    });

    const reconcile = def.action('reconcile', (run) => {
      const enabled = run.anatomy.order.partsOf(treeFamily, 'node').where('disabled', false);
      if (enabled.length === 0) {
        run.set(focusedId, '');
        run.set(focusedLabel, '');
        return;
      }
      if (run.get(focusedId) !== '' && enabled.indexOfId(run.get(focusedId)) < 0) {
        const first = enabled.at(0);
        run.set(focusedId, first.id());
        run.set(focusedLabel, first.get('label'));
      }
    });

    def.anatomy.subscribeParts(treeFamily, 'node', reconcile);
    def.expose.state('focusedId', focusedId);
    def.expose.state('focusedLabel', focusedLabel);
    def.expose.action('focusNext', focusNext);
    def.expose.action('reconcile', reconcile);
    return (r) => r.el('div', {}, [r.slot()]);
  },
});

export const TreeNode = definePrototype({
  name: 'tree-node-fr4',
  setup(def) {
    def.anatomy.claim(treeFamily, { role: 'node' });
    const props = def.props.define({
      label: { type: 'string', default: '' },
      disabled: { type: 'boolean', default: false },
    });
    const focus = asFocusable();
    focus.configure({ disabled: props.disabled });
    const a11y = asAccessible();
    a11y.role('treeitem');
    a11y.state('disabled', props.disabled);
    def.expose.state('label', props.label);
    def.expose.state('disabled', props.disabled);
    def.expose.method('focusSelf', focus.focusSelf);
    return (r) => r.el('div', { tabIndex: 0 }, [r.slot()]);
  },
});

export default definePrototype({
  name: 'tree-shell-fr4',
  setup() {
    return (r) =>
      r.el('div', {}, [
        r.child(TreeRoot, { key: 'root', props: {} }),
        r.child(TreeNode, { key: 'node', props: { label: '', disabled: false } }),
      ]);
  },
});
`;

const TABLE_SOURCE = `
import {
  asAccessible,
  createAnatomyFamily,
  createContextKey,
  definePrototype,
  type TableCoordinates,
} from '@proto.ui/core/authoring';

const tableFamily = createAnatomyFamily('TableFR4', {
  roles: {
    root: {},
    row: {},
    cell: {
      states: { rowId: 'string', rowSpan: 'number', colSpan: 'number' },
    },
  },
});

const rowIdKey = createContextKey<string>('table-row-id');

export const DataTable = definePrototype({
  name: 'data-table-fr4',
  setup(def) {
    def.anatomy.claim(tableFamily, { role: 'root' });
    const rowCount = def.state.define<number>('rowCount', { initialize: () => 0 });
    const colCount = def.state.define<number>('colCount', { initialize: () => 0 });
    const a11y = asAccessible();
    a11y.role('table');
    a11y.state('rowCount', rowCount);
    a11y.state('columnCount', colCount);

    const syncTable = def.action('syncTable', (run) => {
      const cells = run.anatomy.order.partsOf(tableFamily, 'cell');
      if (cells.length === 0) {
        run.set(rowCount, run.anatomy.order.partsOf(tableFamily, 'row').length);
        run.set(colCount, 0);
        return;
      }
      const coords: TableCoordinates = run.anatomy.order.tableCell(
        tableFamily,
        {
          rowRole: 'row',
          cellRole: 'cell',
          rowIdState: 'rowId',
          rowSpanState: 'rowSpan',
          columnSpanState: 'colSpan',
        },
        0
      );
      run.set(rowCount, coords.rowCount);
      run.set(colCount, coords.columnCount);
    });

    def.anatomy.subscribeParts(tableFamily, 'row', syncTable);
    def.anatomy.subscribeParts(tableFamily, 'cell', syncTable);
    def.expose.state('rowCount', rowCount);
    def.expose.state('colCount', colCount);
    def.expose.action('syncTable', syncTable);
    return (r) => r.el('div', {}, [r.slot()]);
  },
});

export const DataRow = definePrototype({
  name: 'data-row-fr4',
  setup(def) {
    def.anatomy.claim(tableFamily, { role: 'row' });
    const selfId = def.state.define<string>('selfId', { initialize: () => '' });
    const rowIndex = def.state.define<number>('rowIndex', { initialize: () => 0 });
    const a11y = asAccessible();
    a11y.role('row');
    a11y.state('rowIndex', rowIndex);
    const syncRow = def.action('syncRow', (run) => {
      run.set(selfId, run.anatomy.order.idOfSelf(tableFamily));
      const idx = run.anatomy.order.indexOfSelf(tableFamily);
      run.set(rowIndex, idx >= 0 ? idx + 1 : 0);
    });
    def.anatomy.subscribeParts(tableFamily, 'row', syncRow);
    def.lifecycle.onCreated(syncRow);
    def.context.provide(rowIdKey, (read) => read.get(selfId));
    def.expose.state('selfId', selfId);
    def.expose.action('syncRow', syncRow);
    return (r) => r.el('div', {}, [r.slot()]);
  },
});

export const DataCell = definePrototype({
  name: 'data-cell-fr4',
  setup(def) {
    def.anatomy.claim(tableFamily, { role: 'cell' });
    const props = def.props.define({
      rowSpan: { type: 'number', default: 1 },
      colSpan: { type: 'number', default: 1 },
    });
    const rowId = def.context.consume(rowIdKey);
    const rowIndex = def.state.define<number>('rowIndex', { initialize: () => 0 });
    const colIndex = def.state.define<number>('colIndex', { initialize: () => 0 });
    const effRowSpan = def.state.define<number>('effRowSpan', { initialize: () => 1 });
    const effColSpan = def.state.define<number>('effColSpan', { initialize: () => 1 });
    const valid = def.state.define<boolean>('valid', { initialize: () => false });

    const a11y = asAccessible();
    a11y.role('cell');
    a11y.state('rowIndex', rowIndex);
    a11y.state('columnIndex', colIndex);
    a11y.state('rowSpan', effRowSpan);
    a11y.state('columnSpan', effColSpan);

    const syncCell = def.action('syncCell', (run) => {
      const idx = run.anatomy.order.indexOfSelf(tableFamily);
      if (idx < 0) return;
      const coords = run.anatomy.order.tableCell(
        tableFamily,
        {
          rowRole: 'row',
          cellRole: 'cell',
          rowIdState: 'rowId',
          rowSpanState: 'rowSpan',
          columnSpanState: 'colSpan',
        },
        idx
      );
      run.set(valid, coords.valid);
      run.set(rowIndex, coords.rowIndex);
      run.set(colIndex, coords.columnIndex);
      run.set(effRowSpan, coords.rowSpan);
      run.set(effColSpan, coords.columnSpan);
    });

    def.anatomy.subscribeParts(tableFamily, 'row', syncCell);
    def.anatomy.subscribeParts(tableFamily, 'cell', syncCell);
    def.expose.state('rowId', rowId);
    def.expose.state('rowSpan', props.rowSpan);
    def.expose.state('colSpan', props.colSpan);
    def.expose.state('valid', valid);
    def.expose.action('syncCell', syncCell);
    return (r) => r.el('div', {}, [r.slot()]);
  },
});

export default definePrototype({
  name: 'table-shell-fr4',
  setup() {
    return (r) =>
      r.el('div', {}, [
        r.child(DataTable, { key: 'table', props: {} }),
        r.child(DataRow, { key: 'row', props: {} }),
        r.child(DataCell, { key: 'cell', props: { rowSpan: 1, colSpan: 1 } }),
      ]);
  },
});
`;

const OVERLAY_HIT_SOURCE = `
import { definePrototype, type HitParticipationMode } from '@proto.ui/core/authoring';

export default definePrototype({
  name: 'overlay-hit-surface',
  setup(def) {
    const props = def.props.define({
      open: { type: 'boolean', default: false },
      locked: { type: 'boolean', default: false },
    });
    const mode = def.derive<HitParticipationMode>('mode', (read) =>
      read.get(props.locked) ? 'disabled' : read.get(props.open) ? 'participating' : 'passthrough'
    );
    def.view.overlay({ open: props.open, portal: false });
    def.view.hitParticipation({ mode });
    return (r) => r.el('div', {}, [r.slot()]);
  },
});
`;

test('FR-4 Menu: strict typechecks across React, Vue 3, Vue 2, Web Components and executes roving focus, typeahead, insert/move/delete on React', async () => {
  const menuIr = produce(MENU_SOURCE, 'default', 'MenuShell');

  for (const [label, emit, target] of [
    ['react', emitReact, 'react'],
    ['vue3', emitVue3, 'vue3'],
    ['vue2', emitVue2, 'vue2'],
    ['web-components', emitWebComponents, 'web-components'],
  ]) {
    const code = emit(menuIr, { componentName: 'MenuShell' });
    typecheckNativeModule(code, target);
  }

  const menuCode = emitReact(menuIr, { componentName: 'MenuShell' });

  await withHappyDom(async () => {
    const React = require('react');
    const { createRoot } = require('react-dom/client');
    const { act } = require('react');
    globalThis.IS_REACT_ACT_ENVIRONMENT = true;

    const { MenuRoot, MenuItem } = loadModule(menuCode);

    const container = document.createElement('div');
    document.body.appendChild(container);
    const root = createRoot(container);
    const menuRef = React.createRef();
    const itemRefs = new Map();

    const renderList = async (entries) => {
      await act(async () => {
        root.render(
          React.createElement(
            MenuRoot,
            { ref: menuRef },
            entries.map((entry) => {
              if (!itemRefs.has(entry.key)) itemRefs.set(entry.key, React.createRef());
              return React.createElement(
                MenuItem,
                {
                  key: entry.key,
                  ref: itemRefs.get(entry.key),
                  label: entry.label,
                  disabled: Boolean(entry.disabled),
                },
                entry.label
              );
            })
          )
        );
      });
    };

    await renderList([
      { key: 'a', label: 'Café' },
      { key: 'b', label: 'Banana', disabled: true },
      { key: 'c', label: 'Cherry' },
    ]);

    await act(async () => {
      menuRef.current.reconcile();
    });
    assert.equal(menuRef.current.count, 2);
    const cafeId = menuRef.current.activeId;
    assert.equal(menuRef.current.activeLabel, 'Café');
    assert.match(cafeId, /^pui-part-\d+$/);
    assert.equal(itemRefs.get('a').current.selfId, cafeId);

    // Roving focus skips disabled Banana -> Cherry, pings Cherry
    await act(async () => {
      menuRef.current.move(1, false);
    });
    assert.equal(menuRef.current.activeLabel, 'Cherry');
    assert.equal(itemRefs.get('c').current.pings, 1);

    // Clamp at end (wrap=false)
    await act(async () => {
      menuRef.current.move(1, false);
    });
    assert.equal(menuRef.current.activeLabel, 'Cherry');

    // Wrap around (wrap=true) -> Café
    await act(async () => {
      menuRef.current.move(1, true);
    });
    assert.equal(menuRef.current.activeId, cafeId);

    // Unicode-folded typeahead skips disabled Banana and matches Cherry / Café
    await act(async () => {
      menuRef.current.typeahead('b');
    });
    assert.equal(menuRef.current.activeId, cafeId);
    await act(async () => {
      menuRef.current.typeahead('ch');
    });
    assert.equal(menuRef.current.activeLabel, 'Cherry');
    await act(async () => {
      menuRef.current.typeahead('cafe');
    });
    assert.equal(menuRef.current.activeId, cafeId);

    // Dynamic MOVE + INSERT: insert Date at start, move Café to end -> activeId stays identical!
    await renderList([
      { key: 'd', label: 'Date' },
      { key: 'c', label: 'Cherry' },
      { key: 'b', label: 'Banana', disabled: true },
      { key: 'a', label: 'Café' },
    ]);
    await act(async () => {
      menuRef.current.reconcile();
    });
    assert.equal(menuRef.current.count, 3);
    assert.equal(menuRef.current.activeId, cafeId);
    assert.equal(menuRef.current.activeLabel, 'Café');

    // Dynamic DELETE of active item (Café) -> deterministic fallback to first enabled item (Date)
    await renderList([
      { key: 'd', label: 'Date' },
      { key: 'c', label: 'Cherry' },
      { key: 'b', label: 'Banana', disabled: true },
    ]);
    await act(async () => {
      menuRef.current.reconcile();
    });
    assert.equal(menuRef.current.count, 2);
    assert.equal(menuRef.current.activeLabel, 'Date');
    assert.notEqual(menuRef.current.activeId, cafeId);

    await act(async () => {
      root.unmount();
    });
  });
});

test('FR-4 Listbox/Tree: roving focus with focusSelf and identity preservation across reorder/delete', async () => {
  const treeIr = produce(LISTBOX_TREE_SOURCE, 'default', 'TreeShell');

  const treeCode = emitReact(treeIr, { componentName: 'TreeShell' });
  typecheckNativeModule(treeCode, 'react');

  await withHappyDom(async () => {
    const React = require('react');
    const { createRoot } = require('react-dom/client');
    const { act } = require('react');
    globalThis.IS_REACT_ACT_ENVIRONMENT = true;

    const { TreeRoot, TreeNode } = loadModule(treeCode);

    const container = document.createElement('div');
    document.body.appendChild(container);
    const root = createRoot(container);
    const treeRef = React.createRef();

    const renderTree = async (nodes) => {
      await act(async () => {
        root.render(
          React.createElement(
            TreeRoot,
            { ref: treeRef },
            nodes.map((n) =>
              React.createElement(
                TreeNode,
                { key: n.key, label: n.label, disabled: Boolean(n.disabled) },
                n.label
              )
            )
          )
        );
      });
    };

    await renderTree([
      { key: 'n1', label: 'Root-1' },
      { key: 'n2', label: 'Child-Disabled', disabled: true },
      { key: 'n3', label: 'Root-2' },
    ]);

    await act(async () => {
      treeRef.current.focusNext(1, true);
    });
    const firstId = treeRef.current.focusedId;
    assert.equal(treeRef.current.focusedLabel, 'Root-1');
    assert.equal(document.activeElement?.textContent, 'Root-1');

    // Step forward skips disabled node -> focuses Root-2
    await act(async () => {
      treeRef.current.focusNext(1, true);
    });
    const secondId = treeRef.current.focusedId;
    assert.equal(treeRef.current.focusedLabel, 'Root-2');
    assert.equal(document.activeElement?.textContent, 'Root-2');
    assert.notEqual(secondId, firstId);

    // Reorder preserves focusedId; deleting focused node falls back to Root-1
    await renderTree([
      { key: 'n3', label: 'Root-2' },
      { key: 'n1', label: 'Root-1' },
    ]);
    await act(async () => {
      treeRef.current.reconcile();
    });
    assert.equal(treeRef.current.focusedId, secondId);

    await renderTree([{ key: 'n1', label: 'Root-1' }]);
    await act(async () => {
      treeRef.current.reconcile();
    });
    assert.equal(treeRef.current.focusedId, firstId);
    assert.equal(treeRef.current.focusedLabel, 'Root-1');

    await act(async () => {
      root.unmount();
    });
  });
});

test('FR-4 Data Table: tableCell 2D coordinates with rowSpan/colSpan project to FR-1 aria-* attributes across insert/move/delete', async () => {
  const tableIr = produce(TABLE_SOURCE, 'default', 'TableShell');

  for (const [label, emit, target] of [
    ['react', emitReact, 'react'],
    ['vue3', emitVue3, 'vue3'],
    ['vue2', emitVue2, 'vue2'],
    ['web-components', emitWebComponents, 'web-components'],
  ]) {
    const code = emit(tableIr, { componentName: 'TableShell' });
    typecheckNativeModule(code, target);
  }

  const tableCode = emitReact(tableIr, { componentName: 'TableShell' });

  await withHappyDom(async () => {
    const React = require('react');
    const { createRoot } = require('react-dom/client');
    const { act } = require('react');
    globalThis.IS_REACT_ACT_ENVIRONMENT = true;

    const { DataTable, DataRow, DataCell } = loadModule(tableCode);

    const container = document.createElement('div');
    document.body.appendChild(container);
    const root = createRoot(container);
    const tableRef = React.createRef();
    const rowRefs = new Map();
    const cellRefs = new Map();

    const syncAll = async () => {
      await act(async () => {
        for (const ref of rowRefs.values()) ref.current?.syncRow?.();
      });
      await act(async () => {
        tableRef.current?.syncTable?.();
        for (const ref of cellRefs.values()) ref.current?.syncCell?.();
      });
    };

    const renderTable = async (rows) => {
      await act(async () => {
        root.render(
          React.createElement(
            DataTable,
            { ref: tableRef },
            rows.map((row) => {
              if (!rowRefs.has(row.key)) rowRefs.set(row.key, React.createRef());
              return React.createElement(
                DataRow,
                { key: row.key, ref: rowRefs.get(row.key) },
                row.cells.map((cell) => {
                  if (!cellRefs.has(cell.key)) cellRefs.set(cell.key, React.createRef());
                  return React.createElement(
                    DataCell,
                    {
                      key: cell.key,
                      ref: cellRefs.get(cell.key),
                      rowSpan: cell.rowSpan ?? 1,
                      colSpan: cell.colSpan ?? 1,
                    },
                    cell.key
                  );
                })
              );
            })
          )
        );
      });
      await syncAll();
    };

    // Row 1: [A (rowSpan=2, colSpan=1), B (rowSpan=1, colSpan=2)]
    // Row 2: [C (1x1 -> lands at rowIndex=2, colIndex=2 because A occupies col 1)]
    await renderTable([
      {
        key: 'r1',
        cells: [
          { key: 'A', rowSpan: 2, colSpan: 1 },
          { key: 'B', rowSpan: 1, colSpan: 2 },
        ],
      },
      {
        key: 'r2',
        cells: [{ key: 'C', rowSpan: 1, colSpan: 1 }],
      },
    ]);

    const tableEl = container.querySelector('[role="table"]');
    assert.equal(tableEl?.getAttribute('aria-rowcount'), '2');
    assert.equal(tableEl?.getAttribute('aria-colcount'), '3');

    const cellsByText = new Map(
      [...container.querySelectorAll('[role="cell"]')].map((el) => [el.textContent, el])
    );
    assert.equal(cellsByText.get('A')?.getAttribute('aria-rowindex'), '1');
    assert.equal(cellsByText.get('A')?.getAttribute('aria-colindex'), '1');
    assert.equal(cellsByText.get('A')?.getAttribute('aria-rowspan'), '2');
    assert.equal(cellsByText.get('B')?.getAttribute('aria-colindex'), '2');
    assert.equal(cellsByText.get('B')?.getAttribute('aria-colspan'), '2');
    assert.equal(cellsByText.get('C')?.getAttribute('aria-rowindex'), '2');
    assert.equal(cellsByText.get('C')?.getAttribute('aria-colindex'), '2');

    // Dynamic INSERT of a header row at index 0 shifts all row indices by +1!
    await renderTable([
      {
        key: 'r0',
        cells: [{ key: 'H', rowSpan: 1, colSpan: 3 }],
      },
      {
        key: 'r1',
        cells: [
          { key: 'A', rowSpan: 2, colSpan: 1 },
          { key: 'B', rowSpan: 1, colSpan: 2 },
        ],
      },
      {
        key: 'r2',
        cells: [{ key: 'C', rowSpan: 1, colSpan: 1 }],
      },
    ]);

    assert.equal(tableEl?.getAttribute('aria-rowcount'), '3');
    const shifted = new Map(
      [...container.querySelectorAll('[role="cell"]')].map((el) => [el.textContent, el])
    );
    assert.equal(shifted.get('H')?.getAttribute('aria-rowindex'), '1');
    assert.equal(shifted.get('A')?.getAttribute('aria-rowindex'), '2');
    assert.equal(shifted.get('C')?.getAttribute('aria-rowindex'), '3');
    assert.equal(shifted.get('C')?.getAttribute('aria-colindex'), '2');

    await act(async () => {
      root.unmount();
    });
  });
});

test('FR-4 mixed grid: checked source typechecks in all four Web SDKs', () => {
  const ir = produce(MIXED_TABLE_SOURCE, 'default', 'MixedGridShell');
  for (const target of WEB_TARGETS)
    typecheckNativeModule(emitTargetSync(target, ir, { componentName: 'MixedGridShell' }), target);
});
test('tracked native diagnostic: mixed grid coordinates', () => {
  // Probe the operation without the fixture's accessible rowIndex, itself
  // an existing native-target limitation, so unsupported coordinates cannot
  // accidentally be presumed available there.
  const nativeProbe = produce(
    `
      import { createAnatomyFamily, definePrototype } from '@proto.ui/core/authoring';
      const family = createAnatomyFamily('native-mixed-query', { roles: {
        root: {}, row: {},
        cell: { states: { rowId: 'string' } },
        headerCell: { states: { rowId: 'string' } },
      } });
      export default definePrototype({
        name: 'native-mixed-query',
        setup(def) {
          def.anatomy.claim(family, { role: 'root' });
          const count = def.state.define<number>('count', { initialize: () => 0 });
          def.expose.action('inspect', def.action('inspect', (run) => {
            const coordinates = run.anatomy.order.tableCell(family, {
              rowRole: 'row', cellRole: 'cell', additionalCellRole: 'headerCell', rowIdState: 'rowId'
            }, 0);
            run.set(count, coordinates.columnCount);
          }));
          def.expose.state('count', count);
          return (r) => r.el('div');
        },
      });
    `,
    'default',
    'NativeMixedQuery'
  );
  assertTrackedNativeGap(nativeProbe, 'anatomy.tableCell', 'github:Proto-UI/Proto-UI#3898');
});

for (const target of NATIVE_TARGETS)
  test.skip(`${target}: mixed grid coordinates behavior (#3898)`, () => {});

test('FR-4 mixed grid: invalid additional role, state, or checked shape is rejected', () => {
  for (const role of ['cell', 'row', 'unknown', 'wrong']) {
    const result = produce(
      MIXED_TABLE_SOURCE.replace(
        "additionalCellRole: 'headerCell'",
        `additionalCellRole: '${role}'`
      ),
      'default',
      'BadMixedGrid',
      { expectProduced: false }
    );
    assert.equal(result.status, 'unavailable', role);
    assert.ok(
      result.diagnostics.some(
        (d) => d.code.startsWith('PUI_ANATOMY_') || d.code.startsWith('PUI_TYPESCRIPT_')
      ),
      JSON.stringify(result.diagnostics)
    );
  }
  const ir = produce(MIXED_TABLE_SOURCE, 'default', 'MixedGridChecked');
  const visitTableOp = (value) => {
    if (value && typeof value === 'object') {
      if (value.kind === 'capOp' && value.cap === 'anatomy' && value.op === 'tableCell')
        return value;
      for (const child of Object.values(value)) {
        const found = visitTableOp(child);
        if (found) return found;
      }
    }
  };
  const operation = visitTableOp(ir);
  assert.equal(operation.args.length, 8);
  for (const alter of [
    (op) => {
      op.args[7].value.value = 'cell';
    },
    (op) => {
      op.args[7].value.value = 'wrong';
    },
    (op) => {
      op.args.push(op.args[7]);
    },
  ]) {
    const invalid = structuredClone(ir);
    alter(visitTableOp(invalid));
    assert.throws(() => validateComponent(invalid), /tableCell/);
  }
});

test('FR-4 Overlay + HitParticipation composition works across React, Vue 3, Vue 2, and Web Components', async () => {
  const ir = produce(OVERLAY_HIT_SOURCE, 'default', 'OverlayHitSurface');

  for (const [label, emit, target] of [
    ['react', emitReact, 'react'],
    ['vue3', emitVue3, 'vue3'],
    ['vue2', emitVue2, 'vue2'],
    ['web-components', emitWebComponents, 'web-components'],
  ]) {
    const code = emit(ir, { componentName: 'OverlayHitSurface' });
    typecheckNativeModule(code, target);
  }

  const reactCode = emitReact(ir, { componentName: 'OverlayHitSurface' });
  const vue3Code = emitVue3(ir, { componentName: 'OverlayHitSurface' });

  await withHappyDom(async () => {
    const React = require('react');
    const { createRoot } = require('react-dom/client');
    const { act } = require('react');
    globalThis.IS_REACT_ACT_ENVIRONMENT = true;

    const { OverlayHitSurface } = loadModule(reactCode);
    const container = document.createElement('div');
    document.body.appendChild(container);
    const root = createRoot(container);

    // Closed -> passthrough
    await act(async () => {
      root.render(React.createElement(OverlayHitSurface, { open: false, locked: false }, 'Panel'));
    });
    const el = container.querySelector('div');
    assert.ok(el, 'expected overlay surface div');
    assert.equal(el.style.pointerEvents, 'none');
    assert.equal(el.getAttribute('data-pui-hit-participation'), 'passthrough');

    // Open -> participating (restores pointer-events & clears attribute)
    await act(async () => {
      root.render(React.createElement(OverlayHitSurface, { open: true, locked: false }, 'Panel'));
    });
    assert.equal(el.style.pointerEvents, '');
    assert.equal(el.getAttribute('data-pui-hit-participation'), null);

    // Locked -> disabled
    await act(async () => {
      root.render(React.createElement(OverlayHitSurface, { open: true, locked: true }, 'Panel'));
    });
    assert.equal(el.style.pointerEvents, 'none');
    assert.equal(el.getAttribute('data-pui-hit-participation'), 'disabled');

    await act(async () => {
      root.unmount();
    });

    // Vue 3 live DOM check
    const Vue = require('vue');
    const { OverlayHitSurface: VueOverlayHit } = loadModule(vue3Code);
    const vueHost = document.createElement('div');
    document.body.appendChild(vueHost);
    const state = Vue.reactive({ open: false, locked: false });
    const app = Vue.createApp({
      render() {
        return Vue.h(VueOverlayHit, { open: state.open, locked: state.locked }, () => 'Panel');
      },
    });
    app.mount(vueHost);
    await Vue.nextTick();
    const vueEl = vueHost.querySelector('div');
    assert.ok(vueEl, 'expected vue overlay surface div');
    assert.equal(vueEl.style.pointerEvents, 'none');
    assert.equal(vueEl.getAttribute('data-pui-hit-participation'), 'passthrough');

    state.open = true;
    await Vue.nextTick();
    assert.equal(vueEl.style.pointerEvents, '');
    assert.equal(vueEl.getAttribute('data-pui-hit-participation'), null);

    app.unmount();
  });
});

test('FR-4 negative diagnostics: invalid hitParticipation modes, invalid anatomy ops, and non-web host fail-closed', () => {
  // 1. Static invalid hitParticipation mode
  const badStatic = produce(
    `
      import { definePrototype } from '@proto.ui/core/authoring';
      export default definePrototype({
        name: 'bad-hit-static',
        setup(def) {
          def.view.hitParticipation({ mode: 'blocked' as any });
          return (r) => r.el('div');
        },
      });
    `,
    'default',
    'BadHitStatic',
    { expectProduced: false }
  );
  assert.equal(badStatic.status, 'unavailable');
  assert.ok(badStatic.diagnostics.some((d) => d.code === 'PUI_HIT_PARTICIPATION_MODE'));

  // 2. Dynamic handle with invalid enum literal
  const badDynamic = produce(
    `
      import { definePrototype } from '@proto.ui/core/authoring';
      export default definePrototype({
        name: 'bad-hit-dynamic',
        setup(def) {
          const mode = def.state.define<'participating' | 'blocked'>('mode', { initialize: () => 'participating' });
          def.view.hitParticipation({ mode: mode as any });
          return (r) => r.el('div');
        },
      });
    `,
    'default',
    'BadHitDynamic',
    { expectProduced: false }
  );
  assert.equal(badDynamic.status, 'unavailable');
  assert.ok(badDynamic.diagnostics.some((d) => d.code === 'PUI_HIT_PARTICIPATION_MODE'));

  // 3. matchPrefix on non-string state
  const badMatchPrefix = produce(
    `
      import { createAnatomyFamily, definePrototype } from '@proto.ui/core/authoring';
      const fam = createAnatomyFamily('bad-prefix', { roles: { root: {}, item: { states: { disabled: 'boolean' } } } });
      export default definePrototype({
        name: 'bad-prefix-state',
        setup(def) {
          def.anatomy.claim(fam, { role: 'root' });
          def.action('go', (run) => {
            run.anatomy.order.partsOf(fam, 'item').matchPrefix('disabled', 'a');
          });
          return (r) => r.el('div');
        },
      });
    `,
    'default',
    'BadPrefixState',
    { expectProduced: false }
  );
  assert.equal(badMatchPrefix.status, 'unavailable');
  assert.ok(
    badMatchPrefix.diagnostics.some(
      (d) => d.code === 'PUI_ANATOMY_STATE' || d.code.startsWith('PUI_TYPESCRIPT_')
    )
  );

  // 4. tableCell with non-number span state
  const badTableSpan = produce(
    `
      import { createAnatomyFamily, definePrototype } from '@proto.ui/core/authoring';
      const fam = createAnatomyFamily('bad-table', {
        roles: { root: {}, row: {}, cell: { states: { rowId: 'string', badSpan: 'string' } } },
      });
      export default definePrototype({
        name: 'bad-table-span',
        setup(def) {
          def.anatomy.claim(fam, { role: 'root' });
          def.action('go', (run) => {
            run.anatomy.order.tableCell(
              fam,
              { rowRole: 'row', cellRole: 'cell', rowIdState: 'rowId', rowSpanState: 'badSpan' },
              0
            );
          });
          return (r) => r.el('div');
        },
      });
    `,
    'default',
    'BadTableSpan',
    { expectProduced: false }
  );
  assert.equal(badTableSpan.status, 'unavailable');
  assert.ok(
    badTableSpan.diagnostics.some(
      (d) => d.code === 'PUI_ANATOMY_STATE' || d.code.startsWith('PUI_TYPESCRIPT_')
    )
  );

  // 5. GPUI fails closed with a structured host-lowering diagnostic
  const hitOnlyIr = produce(
    `
      import { definePrototype } from '@proto.ui/core/authoring';
      export default definePrototype({
        name: 'hit-only-nonweb',
        setup(def) {
          def.view.hitParticipation({ mode: 'passthrough' });
          return (r) => r.el('div');
        },
      });
    `,
    'default',
    'HitOnlyNonWeb'
  );
  assert.throws(
    () => emitGpui(hitOnlyIr, { componentName: 'HitOnlyNonWeb' }),
    (err) => err?.code === 'host-lowering' && /let presses through/.test(err.message)
  );

  const menuRootIr = produce(MENU_SOURCE, 'MenuRoot', 'MenuRoot');
  assert.throws(
    () => emitGpui(menuRootIr, { componentName: 'MenuRoot' }),
    (err) => {
      const { start, end } = err.source;
      return (
        err.code === 'host-lowering' &&
        /no part in this module claims the role item\b/.test(err.message) &&
        MENU_SOURCE.slice(start, end) ===
          "def.anatomy.subscribeParts(menuFamily, 'item', reconcile)"
      );
    },
    'gpui should fail closed on anatomy'
  );
  // Flutter finds the parts of other modules while it runs.
  assert.match(emitFlutter(menuRootIr, { componentName: 'MenuRoot' }), /SemanticsRole\.menu\b/);

  // 6. Direct IR validator rejects malformed anatomy.step arity and non-string anatomy.matchPrefix state
  const malformedIr = structuredClone(menuRootIr);
  const moveBehavior = malformedIr.behaviors.find((b) => b.binding.name === 'move');
  assert.ok(moveBehavior);
  const mutateCap = (node, op, fn) => {
    if (!node || typeof node !== 'object') return false;
    if (node.kind === 'capOp' && node.cap === 'anatomy' && node.op === op) {
      fn(node);
      return true;
    }
    for (const value of Object.values(node)) {
      if (Array.isArray(value)) {
        for (const item of value) if (mutateCap(item, op, fn)) return true;
      } else if (mutateCap(value, op, fn)) return true;
    }
    return false;
  };
  assert.equal(
    mutateCap(moveBehavior, 'step', (node) => {
      node.args = node.args.slice(0, 2);
    }),
    true
  );
  assert.throws(
    () => validateComponent(malformedIr),
    (err) => err?.code === 'wrong-arity' && /anatomy\.step expects 4 arguments/.test(err.message)
  );

  const malformedPrefixIr = structuredClone(menuRootIr);
  const typeaheadBehavior = malformedPrefixIr.behaviors.find((b) => b.binding.name === 'typeahead');
  assert.ok(typeaheadBehavior);
  assert.equal(
    mutateCap(typeaheadBehavior, 'matchPrefix', (node) => {
      node.args[1] = { kind: 'lit', value: { kind: 'text', value: 'disabled' } };
    }),
    true
  );
  assert.throws(
    () => validateComponent(malformedPrefixIr),
    (err) => err?.code === 'ir-shape' && /matchPrefix/.test(err.message)
  );
});
