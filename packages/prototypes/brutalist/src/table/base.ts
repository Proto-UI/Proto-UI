import { defineAsHook } from '@proto.ui/core';
import {
  tableCaption,
  tableCell,
  tableHeaderCell,
  tableRoot,
  tableRow,
} from '@proto.ui/prototypes-base/table';

// Base Table 目前只导出原型。通过原有的 asHook 边界保留结构、无障碍和实例归属。
export const asTableRoot = defineAsHook({ ...tableRoot, name: 'as-brutalist-table-root' });
export const asTableCaption = defineAsHook({ ...tableCaption, name: 'as-brutalist-table-caption' });
export const asTableRow = defineAsHook({ ...tableRow, name: 'as-brutalist-table-row' });
export const asTableHeaderCell = defineAsHook({
  ...tableHeaderCell,
  name: 'as-brutalist-table-header-cell',
});
export const asTableCell = defineAsHook({ ...tableCell, name: 'as-brutalist-table-cell' });
