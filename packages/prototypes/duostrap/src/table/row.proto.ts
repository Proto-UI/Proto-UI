import { definePrototype, type Prototype } from '@proto.ui/core/authoring';
import { asTableRow } from './base';
import { useTableRowPaint } from './paint';
import type { DuostrapTableRowExposes, DuostrapTableRowProps } from './types';

export const tableRow = definePrototype({
  name: 'duostrap-table-row',
  setup() {
    asTableRow();
    useTableRowPaint();
    return (r) => r.slot();
  },
}) as unknown as Prototype<DuostrapTableRowProps, DuostrapTableRowExposes>;

export default tableRow;
