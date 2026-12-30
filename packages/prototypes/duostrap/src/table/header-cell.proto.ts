import { definePrototype, type Prototype } from '@proto.ui/core/authoring';
import { asTableHeaderCell } from './base';
import { useTableHeaderCellPaint } from './paint';
import type { DuostrapTableHeaderCellExposes, DuostrapTableHeaderCellProps } from './types';

export const tableHeaderCell = definePrototype({
  name: 'duostrap-table-header-cell',
  setup() {
    const behavior = asTableHeaderCell();
    const table = behavior.getAsHookHandle?.('asTableStructure:headerCell');
    if (!table)
      throw new Error('[duostrap-table-header-cell] Base Table Structure handle required.');
    useTableHeaderCellPaint({ row: table.states.row });
    return (r) => r.slot();
  },
}) as unknown as Prototype<DuostrapTableHeaderCellProps, DuostrapTableHeaderCellExposes>;

export default tableHeaderCell;
