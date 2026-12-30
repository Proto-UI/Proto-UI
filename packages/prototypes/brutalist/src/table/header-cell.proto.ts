import type { Prototype } from '../transition/base-bridge';
import { definePrototype, tw } from '@proto.ui/core/authoring';
import { asTableHeaderCell } from './base';
import type { BrutalistTableHeaderCellExposes, BrutalistTableHeaderCellProps } from './types';

export const tableHeaderCell = definePrototype({
  name: 'brutalist-table-header-cell',
  setup(def) {
    asTableHeaderCell();
    def.rule({
      when: () => true,
      style: tw(
        'table-cell h-12 text-start align-middle whitespace-nowrap px-4 py-3 text-sm font-heading font-semibold'
      ),
    });
    return (r) => r.slot();
  },
}) as Prototype<BrutalistTableHeaderCellProps, BrutalistTableHeaderCellExposes>;

export { tableHeaderCell as brutalistTableHeaderCell };
export default tableHeaderCell;
