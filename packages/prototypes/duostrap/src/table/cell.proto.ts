import { definePrototype } from '@proto.ui/core/authoring';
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
});

export default tableCell;
