import { definePrototype, tw } from '@proto.ui/core/authoring';
import { defineAsHook } from '@proto.ui/core';
import { tableCaption as baseTableCaption } from '@proto.ui/prototypes-base/table';
import { setupShadcnStyleSelection04 } from '../style-scope/authoring';

// Throwaway probe (never merged): the smallest 0.4 rewrite of
// shadcn/src/table/caption.proto.ts while Base table is still 0.3.
const asTableCaption = defineAsHook({
  ...baseTableCaption,
  name: 'as-shadcn-table-caption-probe04',
});

export default definePrototype({
  name: 'shadcn-table-caption-probe04',
  setup(def) {
    asTableCaption();
    setupShadcnStyleSelection04(def, 'new-york-v4');
    def.rule({ when: () => true, style: tw('table-caption mt-4 text-muted-foreground') });
    return (r) => r.slot();
  },
});
