import { asPart } from '../transition/base-bridge';
import {
  tableCaption,
  tableCell,
  tableHeaderCell,
  tableRoot,
  tableRow,
} from '@proto.ui/prototypes-base/table';

// Base Table 只导出原型。各部件共用相同的命名规则，并保留 Base 模块与 setup。
export const asTableRoot = asPart(tableRoot, 'as-brutalist-table-root');
export const asTableCaption = asPart(tableCaption, 'as-brutalist-table-caption');
export const asTableRow = asPart(tableRow, 'as-brutalist-table-row');
export const asTableHeaderCell = asPart(tableHeaderCell, 'as-brutalist-table-header-cell');
export const asTableCell = asPart(tableCell, 'as-brutalist-table-cell');
