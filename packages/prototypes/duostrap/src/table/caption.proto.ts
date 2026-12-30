import { definePrototype, tw, type Prototype } from '@proto.ui/core/authoring';
import { asTableCaption } from './base';
import type { TableCaptionProps, TableCaptionExposes } from '@proto.ui/prototypes-base/table';

export const tableCaption = definePrototype({
  name: 'duostrap-table-caption',
  setup(def) {
    asTableCaption();
    // Upstream does not turn the table caption into a padded panel or heading.
    def.rule({
      when: () => true,
      style: tw('table-caption py-[6px] text-center font-normal text-muted-foreground'),
    });
    return (r) => r.slot();
  },
}) as unknown as Prototype<TableCaptionProps, TableCaptionExposes>;

export default tableCaption;
