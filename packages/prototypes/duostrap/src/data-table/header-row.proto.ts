import { definePrototype, tw, type Prototype } from '@proto.ui/core/authoring';
import {
  asDataTableHeaderRow,
  type DataTableHeaderRowProps,
  type DataTableHeaderRowExposes,
} from '@proto.ui/prototypes-base/data-table';
export const dataTableHeaderRow = definePrototype({
  name: 'duostrap-data-table-header-row',
  setup(def) {
    asDataTableHeaderRow();
    def.rule({
      when: () => true,
      style: tw('table-row'),
    });
    return (r) => r.slot();
  },
}) as unknown as Prototype<DataTableHeaderRowProps, DataTableHeaderRowExposes>;
export { dataTableHeaderRow as duostrapDataTableHeaderRow };
