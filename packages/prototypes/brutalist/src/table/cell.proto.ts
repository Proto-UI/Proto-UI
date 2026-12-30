import type { Prototype } from '../transition/base-bridge';
import { definePrototype, tw } from '@proto.ui/core/authoring';
import { asTableCell } from './base';
import type { BrutalistTableCellExposes, BrutalistTableCellProps } from './types';

export const tableCell = definePrototype({
  name: 'brutalist-table-cell',
  setup(def) {
    asTableCell();
    def.rule({
      when: () => true,
      style: tw('table-cell align-middle whitespace-nowrap px-4 py-3 text-sm'),
    });
    return (r) => r.slot();
  },
}) as Prototype<BrutalistTableCellProps, BrutalistTableCellExposes>;

export { tableCell as brutalistTableCell };
export default tableCell;
