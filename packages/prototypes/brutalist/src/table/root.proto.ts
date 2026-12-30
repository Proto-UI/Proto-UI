import { definePrototype, tw, type Prototype } from '@proto.ui/core/authoring';
import { asTableRoot } from './base';
import type { BrutalistTableRootExposes, BrutalistTableRootProps } from './types';

// Source: neobrutalism-components 3306a802; see THIRD_PARTY_NOTICES.md. The
// pinned collection ships no standalone table component, so the surface follows
// the family's authored container grammar: Card's framed panel
// (rounded-base + 2px black border + 4px/4px solid offset shadow) combined
// with the data-table sibling's squared native-grid container. Width stays
// consumer-owned through the authored wrapper.
const TABLE_SURFACE_TOKENS = [
  'table',
  'w-full',
  'min-w-0',
  'max-w-full',
  'border-collapse',
  'caption-bottom',
  'rounded-none',
  'border-2',
  'border-black',
  'bg-background',
  'text-foreground',
  'font-sans',
  'font-medium',
  'shadow-[4px_4px_0_0_#000]',
].join(' ');

export const tableRoot = definePrototype({
  name: 'brutalist-table-root',
  setup(def) {
    asTableRoot();
    def.rule({ when: () => true, style: tw(TABLE_SURFACE_TOKENS) });
    return (r) => r.slot();
  },
}) as unknown as Prototype<BrutalistTableRootProps, BrutalistTableRootExposes>;

export { tableRoot as brutalistTableRoot };
export default tableRoot;
