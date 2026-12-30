import { defineAsHook, type Prototype, type State } from '@proto.ui/core';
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
function asPart<Props extends object, Exposes, Contract = {}>(
  part: Prototype<Props, Exposes>,
  name: string
) {
  return defineAsHook<Props, Exposes, Contract>({ ...part, name });
}

export const asTableRoot = asPart<TableRootProps, TableRootExposes>(
  baseTableRoot,
  'as-duostrap-table-root-base'
);

export const asTableCaption = asPart<TableCaptionProps, TableCaptionExposes>(
  baseTableCaption,
  'as-duostrap-table-caption-base'
);

export const asTableRow = asPart<TableRowProps, TableRowExposes>(
  baseTableRow,
  'as-duostrap-table-row-base'
);

export type HeaderCellBehaviorContract = {
  asHooks: {
    'asTableStructure:headerCell': {
      readonly states: { readonly row: State<number> };
    };
  };
};

export const asTableHeaderCell = asPart<
  TableHeaderCellProps,
  TableHeaderCellExposes,
  HeaderCellBehaviorContract
>(baseTableHeaderCell, 'as-duostrap-table-header-cell-base');

export const asTableCell = asPart<TableCellProps, TableCellExposes>(
  baseTableCell,
  'as-duostrap-table-cell-base'
);
