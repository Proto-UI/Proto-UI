import type { Prototype } from '@proto.ui/core';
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
  DataTableHeaderRowProps,
  DataTableHeaderRowExposes,
} from '@proto.ui/prototypes-base/data-table';
import {
  dataTableRoot as dataTableRootProto,
  dataTableRow as dataTableRowProto,
  dataTableCell as dataTableCellProto,
  dataTableHeader as dataTableHeaderProto,
  dataTableCaption as dataTableCaptionProto,
} from './data-table.proto';
import previousProto from './previous.proto';
import nextProto from './next.proto';
import { dataTableHeaderRow as headerRowProto } from './header-row.proto';

export const dataTableRoot: Prototype<DataTableRootProps, DataTableRootExposes> =
  dataTableRootProto as unknown as Prototype<DataTableRootProps, DataTableRootExposes>;
export { dataTableRoot as duostrapDataTableRoot };
export const dataTableRow: Prototype<DataTableRowProps, DataTableRowExposes> =
  dataTableRowProto as unknown as Prototype<DataTableRowProps, DataTableRowExposes>;
export { dataTableRow as duostrapDataTableRow };
export const dataTableCell: Prototype<DataTableCellProps, DataTableCellExposes> =
  dataTableCellProto as unknown as Prototype<DataTableCellProps, DataTableCellExposes>;
export { dataTableCell as duostrapDataTableCell };
export const dataTableHeader: Prototype<DataTableHeaderProps, DataTableHeaderExposes> =
  dataTableHeaderProto as unknown as Prototype<DataTableHeaderProps, DataTableHeaderExposes>;
export { dataTableHeader as duostrapDataTableHeader };
export const dataTableCaption: Prototype<DataTableCaptionProps, DataTableCaptionExposes> =
  dataTableCaptionProto as unknown as Prototype<DataTableCaptionProps, DataTableCaptionExposes>;
export { dataTableCaption as duostrapDataTableCaption };
export const dataTablePrevious: Prototype<DataTablePreviousProps, DataTablePreviousExposes> =
  previousProto as unknown as Prototype<DataTablePreviousProps, DataTablePreviousExposes>;
export { dataTablePrevious as duostrapDataTablePrevious };
export const dataTableNext: Prototype<DataTableNextProps, DataTableNextExposes> =
  nextProto as unknown as Prototype<DataTableNextProps, DataTableNextExposes>;
export { dataTableNext as duostrapDataTableNext };
export const dataTableHeaderRow: Prototype<DataTableHeaderRowProps, DataTableHeaderRowExposes> =
  headerRowProto as unknown as Prototype<DataTableHeaderRowProps, DataTableHeaderRowExposes>;
export { dataTableHeaderRow as duostrapDataTableHeaderRow };
export type * from '@proto.ui/prototypes-base/data-table';
