import { defineAsHook, type Prototype } from '@proto.ui/core';
import {
  tableCaption,
  tableCell,
  tableHeaderCell,
  tableRoot,
  tableRow,
} from '@proto.ui/prototypes-base/table';

// Base Table 只导出原型。各部件共用相同的命名规则，并保留 Base 模块与 setup。
function asTablePart<Props extends object, Exposes>(part: Prototype<Props, Exposes>) {
  return defineAsHook({ ...part, name: part.name.replace(/^base-/, 'as-brutalist-') });
}

export const asTableRoot = asTablePart(tableRoot);
export const asTableCaption = asTablePart(tableCaption);
export const asTableRow = asTablePart(tableRow);
export const asTableHeaderCell = asTablePart(tableHeaderCell);
export const asTableCell = asTablePart(tableCell);
