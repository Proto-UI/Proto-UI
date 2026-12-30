import type { Prototype } from '../transition/base-bridge';
import { definePrototype, tw } from '@proto.ui/core/authoring';
import {
  asDataTableHeaderRow,
  type DataTableHeaderRowProps,
  type DataTableHeaderRowExposes,
} from '@proto.ui/prototypes-base/data-table';

export const dataTableHeaderRow = definePrototype({
  name: 'brutalist-data-table-header-row',
  setup(def) {
    asDataTableHeaderRow();
    def.rule({
      when: () => true,
      style: tw(
        'table-row min-w-0 max-w-full bg-background text-foreground border-b-2 border-black font-heading font-bold'
      ),
    });
    return (r) => r.slot();
  },
}) as unknown as Prototype<DataTableHeaderRowProps, DataTableHeaderRowExposes>;

export { dataTableHeaderRow as brutalistDataTableHeaderRow };
