import { defineAsHook, definePrototype, tw } from '@proto.ui/core';
import {
  tableCaption as baseTableCaption,
  type TableCaptionProps,
  type TableCaptionExposes,
} from '@proto.ui/prototypes-base/table';

const asTableCaption = defineAsHook<TableCaptionProps, TableCaptionExposes, {}>({
  ...baseTableCaption,
  name: 'as-duostrap-table-caption-base',
});

export const tableCaption = definePrototype<TableCaptionProps, TableCaptionExposes>({
  rootSurface: {
    resolution: { kind: 'declared', tag: 'caption' },
    layout: {
      kind: 'explicit',
      targets: {
        react: 'table-caption',
        vue3: 'table-caption',
        vue2: 'table-caption',
        'web-components': 'table-caption',
      },
    },
  },
  name: 'duostrap-table-caption',
  modules: asTableCaption.modules,
  setup(def) {
    const behavior = asTableCaption();
    // Upstream does not turn the table caption into a padded panel or heading.
    def.feedback.style.use(
      tw('table-caption py-[6px] text-center font-normal text-muted-foreground')
    );
    return behavior.render;
  },
});

export default tableCaption;
