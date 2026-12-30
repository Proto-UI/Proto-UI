import type { Prototype } from '@proto.ui/core';
import type {
  TableCaptionProps,
  TableCaptionExposes,
  TableHeaderCellProps,
  TableHeaderCellExposes,
  TableCellProps,
  TableCellExposes,
} from '@proto.ui/prototypes-base/table';
import { tableRoot as tableRootProto } from './root.proto';
import { tableCaption as captionProto } from './caption.proto';
import { tableRow as rowProto } from './row.proto';
import { tableHeaderCell as headerCellProto } from './header-cell.proto';
import { tableCell as cellProto } from './cell.proto';
import type {
  DuostrapTableRootProps,
  DuostrapTableRootExposes,
  DuostrapTableRowProps,
  DuostrapTableRowExposes,
  DuostrapTableHeaderCellProps,
  DuostrapTableHeaderCellExposes,
  DuostrapTableCellProps,
  DuostrapTableCellExposes,
} from './types';

export const tableRoot: Prototype<DuostrapTableRootProps, DuostrapTableRootExposes> =
  tableRootProto as unknown as Prototype<DuostrapTableRootProps, DuostrapTableRootExposes>;
export { tableRoot as default, tableRoot as duostrapTableRoot };
export const tableCaption: Prototype<TableCaptionProps, TableCaptionExposes> =
  captionProto as unknown as Prototype<TableCaptionProps, TableCaptionExposes>;
export { tableCaption as duostrapTableCaption };
export const tableRow: Prototype<DuostrapTableRowProps, DuostrapTableRowExposes> =
  rowProto as unknown as Prototype<DuostrapTableRowProps, DuostrapTableRowExposes>;
export { tableRow as duostrapTableRow };
export const tableHeaderCell: Prototype<
  DuostrapTableHeaderCellProps,
  DuostrapTableHeaderCellExposes
> = headerCellProto as unknown as Prototype<
  DuostrapTableHeaderCellProps,
  DuostrapTableHeaderCellExposes
>;
export { tableHeaderCell as duostrapTableHeaderCell };
export const tableCell: Prototype<DuostrapTableCellProps, DuostrapTableCellExposes> =
  cellProto as unknown as Prototype<DuostrapTableCellProps, DuostrapTableCellExposes>;
export { tableCell as duostrapTableCell };
export type * from './types';
export type {
  TableRootProps,
  TableRootExposes,
  TableCaptionProps,
  TableCaptionExposes,
  TableRowProps,
  TableRowExposes,
  TableHeaderCellProps,
  TableHeaderCellExposes,
  TableCellProps,
  TableCellExposes,
} from '@proto.ui/prototypes-base/table';
