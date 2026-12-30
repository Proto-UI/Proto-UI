import { defineAsHook, type State } from '@proto.ui/core';
import {
  tableRoot as baseTableRoot,
  tableCaption as baseTableCaption,
  tableRow as baseTableRow,
  tableHeaderCell as baseTableHeaderCell,
  tableCell as baseTableCell,
  type TableRootProps,
  type TableRootExposes,
  type TableCaptionProps,
  type TableCaptionExposes,
  type TableRowProps,
  type TableRowExposes,
  type TableHeaderCellProps,
  type TableHeaderCellExposes,
  type TableCellProps,
  type TableCellExposes,
} from '@proto.ui/prototypes-base/table';

// Base Table intentionally has no public asTable* entries. The public authored
// hook mechanism preserves its exact setup, modules, domain and anonymous slot.
export const asTableRoot = defineAsHook<TableRootProps, TableRootExposes, {}>({
  ...baseTableRoot,
  name: 'as-duostrap-table-root-base',
});

export const asTableCaption = defineAsHook<TableCaptionProps, TableCaptionExposes, {}>({
  ...baseTableCaption,
  name: 'as-duostrap-table-caption-base',
});

export const asTableRow = defineAsHook<TableRowProps, TableRowExposes, {}>({
  ...baseTableRow,
  name: 'as-duostrap-table-row-base',
});

export type HeaderCellBehaviorContract = {
  asHooks: {
    'asTableStructure:headerCell': {
      readonly states: { readonly row: State<number> };
    };
  };
};

export const asTableHeaderCell = defineAsHook<
  TableHeaderCellProps,
  TableHeaderCellExposes,
  HeaderCellBehaviorContract
>({ ...baseTableHeaderCell, name: 'as-duostrap-table-header-cell-base' });

export const asTableCell = defineAsHook<TableCellProps, TableCellExposes, {}>({
  ...baseTableCell,
  name: 'as-duostrap-table-cell-base',
});
