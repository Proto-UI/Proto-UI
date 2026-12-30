import type { Prototype } from '../transition/base-bridge';
import { definePrototype, tw } from '@proto.ui/core/authoring';
import { asTableCaption } from './base';
import type { BrutalistTableCaptionExposes, BrutalistTableCaptionProps } from './types';

export const tableCaption = definePrototype({
  name: 'brutalist-table-caption',
  setup(def) {
    asTableCaption();
    def.rule({ when: () => true, style: tw('table-caption mt-4 text-sm text-foreground') });
    return (r) => r.slot();
  },
}) as unknown as Prototype<BrutalistTableCaptionProps, BrutalistTableCaptionExposes>;

export { tableCaption as brutalistTableCaption };
export default tableCaption;
