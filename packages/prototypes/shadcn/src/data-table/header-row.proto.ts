import { definePrototype, tw } from '@proto.ui/core';
import {
  asDataTableHeaderRow,
  type DataTableHeaderRowProps,
  type DataTableHeaderRowExposes,
} from '@proto.ui/prototypes-base/data-table';
import { setupShadcnStyleSelection, type ShadcnStyleProps } from '../style-scope';

export type ShadcnDataTableHeaderRowProps = DataTableHeaderRowProps & ShadcnStyleProps;

export const dataTableHeaderRow = definePrototype<
  ShadcnDataTableHeaderRowProps,
  DataTableHeaderRowExposes
>({
  rootSurface: {
    resolution: { kind: 'declared', tag: 'tr' },
    layout: {
      kind: 'explicit',
      targets: {
        react: 'table-row',
        vue3: 'table-row',
        vue2: 'table-row',
        'web-components': 'table-row',
      },
    },
    contentModel: 'table-row',
  },
  name: 'shadcn-data-table-header-row',
  modules: asDataTableHeaderRow.modules,
  setup(def) {
    const behavior = asDataTableHeaderRow();
    setupShadcnStyleSelection(def, 'nova');
    def.feedback.style.use(tw('table-row border-b border-border transition-colors'));
    return behavior.render;
  },
});
export { dataTableHeaderRow as shadcnDataTableHeaderRow };
