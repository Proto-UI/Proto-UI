import { definePrototype, type Prototype } from '@proto.ui/core/authoring';
import { asTableCell } from './base';
import { useTableCellPaint } from './paint';
import type { DuostrapTableCellExposes, DuostrapTableCellProps } from './types';

export const tableCell = definePrototype({
  name: 'duostrap-table-cell',
  setup() {
    asTableCell();
    useTableCellPaint();
    return (r) => r.slot();
  },
}) as unknown as Prototype<DuostrapTableCellProps, DuostrapTableCellExposes>;

export default tableCell;
