import {
  asAccessible,
  createAnatomyFamily,
  createContextKey,
  definePrototype,
} from '@proto.ui/core/authoring';

const family = createAnatomyFamily('MixedTableFR4', {
  roles: {
    root: {},
    row: {},
    headerCell: { states: { rowId: 'string', rowSpan: 'number', colSpan: 'number' } },
    cell: { states: { rowId: 'string', rowSpan: 'number', colSpan: 'number' } },
    wrong: { states: { rowId: 'string', rowSpan: 'string', colSpan: 'number' } },
  },
});
const rowKey = createContextKey<string>('mixed-row-id');

export const Grid = definePrototype({
  name: 'mixed-grid',
  setup(def) {
    def.anatomy.claim(family, { role: 'root' });
    asAccessible().role('table');
    return (r) => r.el('div', {}, [r.slot()]);
  },
});
export const Row = definePrototype({
  name: 'mixed-row',
  setup(def) {
    def.anatomy.claim(family, { role: 'row' });
    const rowId = def.state.define<string>('rowId', { initialize: () => '' });
    const rowIndex = def.state.define<number>('rowIndex', { initialize: () => 0 });
    const a11y = asAccessible();
    a11y.role('row');
    a11y.state('rowIndex', rowIndex);
    const syncRow = def.action('syncRow', (run) => {
      run.set(rowId, run.anatomy.order.idOfSelf(family));
      run.set(rowIndex, run.anatomy.order.indexOfSelf(family) + 1);
    });
    // This is an explicit query fixture, not a complete Table lifecycle.
    // Publish row identity only after the consumer confirms domain mount.
    def.expose.action('syncRow', syncRow);
    def.context.provide(rowKey, (read) => read.get(rowId));
    return (r) => r.el('div', {}, [r.slot()]);
  },
});
export const Header = definePrototype({
  name: 'mixed-header',
  setup(def) {
    def.anatomy.claim(family, { role: 'headerCell' });
    const props = def.props.define({
      rowSpan: { type: 'number', default: 2 },
      colSpan: { type: 'number', default: 2 },
    });
    def.expose.state('rowId', def.context.consume(rowKey));
    def.expose.state('rowSpan', props.rowSpan);
    def.expose.state('colSpan', props.colSpan);
    asAccessible().role('columnheader');
    return (r) => r.el('div', {}, [r.slot()]);
  },
});
export const Data = definePrototype({
  name: 'mixed-data',
  setup(def) {
    def.anatomy.claim(family, { role: 'cell' });
    def.expose.state('rowId', def.context.consume(rowKey));
    const rowSpan = def.state.define<number>('rowSpan', { initialize: () => 1 });
    const colSpan = def.state.define<number>('colSpan', { initialize: () => 1 });
    def.expose.state('rowSpan', rowSpan);
    def.expose.state('colSpan', colSpan);
    const rowIndex = def.state.define<number>('rowIndex', { initialize: () => 0 });
    const colIndex = def.state.define<number>('colIndex', { initialize: () => 0 });
    const a11y = asAccessible();
    a11y.role('cell');
    a11y.state('rowIndex', rowIndex);
    a11y.state('columnIndex', colIndex);
    const inspect = def.action('inspect', (run) => {
      const idx = run.anatomy.order.indexOfSelf(family);
      if (idx < 0) return;
      const coords = run.anatomy.order.tableCell(
        family,
        {
          rowRole: 'row',
          cellRole: 'cell',
          additionalCellRole: 'headerCell',
          rowIdState: 'rowId',
          rowSpanState: 'rowSpan',
          columnSpanState: 'colSpan',
        },
        idx
      );
      run.set(rowIndex, coords.rowIndex);
      run.set(colIndex, coords.columnIndex);
    });
    // Explicit query after a real DOM reorder, not a promise of union subscriptions.
    def.event.on('press.commit', inspect);
    def.expose.action('inspect', inspect);
    def.expose.state('columnIndex', colIndex);
    return (r) => r.el('button', {}, [r.slot()]);
  },
});
export default definePrototype({
  name: 'mixed-table-shell',
  setup() {
    return (r) =>
      r.el('div', {}, [
        r.child(Grid, { key: 'grid', props: {} }),
        r.child(Row, { key: 'row', props: {} }),
        r.child(Header, { key: 'header', props: {} }),
        r.child(Data, { key: 'data', props: {} }),
      ]);
  },
});
