import type {
  DataTableRootProps,
  DataTableRootExposes,
  DataTableRowProps,
  DataTableRowExposes,
  DataTableCellProps,
  DataTableCellExposes,
  DataTableHeaderProps,
  DataTableHeaderExposes,
  DataTableCaptionProps,
  DataTableCaptionExposes,
  DataTablePreviousProps,
  DataTablePreviousExposes,
  DataTableNextProps,
  DataTableNextExposes,
} from '@proto.ui/prototypes-base/data-table';
import { definePrototype, tw, type Prototype } from '@proto.ui/core/authoring';
import {
  asDataTableRoot,
  asDataTableRow,
  asDataTableCell,
  asDataTableHeader,
  asDataTableCaption,
} from '@proto.ui/prototypes-base/data-table';
import { baseState } from './base-state';
import {
  useDataTableRowPaint,
  useDataTableCellPaint,
  useDataTableHeaderPaint,
} from './paint';
import dataTablePreviousProto from './previous.proto';
import dataTableNextProto from './next.proto';
export type * from '@proto.ui/prototypes-base/data-table';

// Base owns sorting, paging, selection and passive Table Structure. Bootstrap
// 2.3.2 has .table, not this interactive DataTable protocol. The baseline table
// recipe is used while guarding display tokens against Base's hidden state.
export const dataTableRoot = definePrototype({
  name: 'duostrap-data-table-root',
  setup(def) {
    asDataTableRoot();
    def.rule({
      when: () => true,
      style: tw(
        'table w-full max-w-full mb-[20px] border-collapse border-spacing-0 bg-transparent font-sans text-[14px] leading-[20px] text-foreground'
      ),
    });
    return (r) => r.slot();
  },
}) as unknown as Prototype<DataTableRootProps, DataTableRootExposes>;
export { dataTableRoot as duostrapDataTableRoot };

export const dataTableRow = definePrototype({
  name: 'duostrap-data-table-row',
  setup() {
    const behavior = asDataTableRow();
    const state = behavior.stateHandles!;
    useDataTableRowPaint({
      hidden: state.hidden,
      selected: state.selected,
      focusVisible: state.focusVisible,
      palette: { selected: 'bg-accent text-accent-foreground' },
    });
    return (r) => r.slot();
  },
}) as unknown as Prototype<DataTableRowProps, DataTableRowExposes>;
export { dataTableRow as duostrapDataTableRow };

export const dataTableCell = definePrototype({
  name: 'duostrap-data-table-cell',
  setup(def) {
    const behavior = asDataTableCell();
    const state = behavior.stateHandles!;
    useDataTableCellPaint({ hidden: state.hidden });
    const value = baseState(def, 'displayValue', state.displayValue);
    const { renderValue } = def.props.define({
      renderValue: { type: 'boolean', default: true, empty: 'fallback' },
    });
    // Base's renderer owns the actual record text, not an anonymous slot copy.
    return (r) => (r.get(renderValue) ? r.el('div', {}, [r.get(value)]) : r.slot());
  },
}) as unknown as Prototype<DataTableCellProps, DataTableCellExposes>;
export { dataTableCell as duostrapDataTableCell };

export const dataTableHeader = definePrototype({
  name: 'duostrap-data-table-header',
  setup() {
    const behavior = asDataTableHeader();
    const state = behavior.stateHandles!;
    useDataTableHeaderPaint({ hidden: state.hidden, sort: state.sort });
    // Header sorting remains with Base. Its public capture does not expose
    // the inherited structure row coordinate, so the source's first-thead
    // border exception cannot be inferred from DOM or arbitrary slot order.
    return (r) => r.slot();
  },
}) as unknown as Prototype<DataTableHeaderProps, DataTableHeaderExposes>;
export { dataTableHeader as duostrapDataTableHeader };

export const dataTableCaption = definePrototype({
  name: 'duostrap-data-table-caption',
  setup(def) {
    asDataTableCaption();
    def.rule({
      when: () => true,
      style: tw('table-caption text-center font-normal'),
    });
    return (r) => r.slot();
  },
}) as unknown as Prototype<DataTableCaptionProps, DataTableCaptionExposes>;
export { dataTableCaption as duostrapDataTableCaption };

// These are standalone Proto paging commands, not a fabricated Bootstrap
// .pagination ul/li topology. Consume passive .btn paint, not another Button.
export const dataTablePrevious: Prototype<DataTablePreviousProps, DataTablePreviousExposes> =
  dataTablePreviousProto as unknown as Prototype<DataTablePreviousProps, DataTablePreviousExposes>;
export { dataTablePrevious as duostrapDataTablePrevious };

export const dataTableNext: Prototype<DataTableNextProps, DataTableNextExposes> =
  dataTableNextProto as unknown as Prototype<DataTableNextProps, DataTableNextExposes>;
export { dataTableNext as duostrapDataTableNext };

export { dataTableHeaderRow, duostrapDataTableHeaderRow } from './header-row.proto';
