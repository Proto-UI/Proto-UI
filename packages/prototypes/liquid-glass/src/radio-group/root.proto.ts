import type { Prototype } from '@proto.ui/core/authoring';
import { definePrototype, tw } from '@proto.ui/core/authoring';
import { asRadioGroupRoot } from '@proto.ui/prototypes-base/radio-group/root/proto';
import type { LiquidGlassRadioGroupRootExposes, LiquidGlassRadioGroupRootProps } from './types';

// Structural semantic owner: the Base collection, roving focus, selection and
// request path stay untouched. The Root paints only group layout — no material
// owner is added for a passive stacking container.
const prototype = definePrototype({
  name: 'liquid-glass-radio-group-root',
  setup(def) {
    asRadioGroupRoot();
    def.rule({
      when: () => true,
      style: tw('flex w-full min-w-0 flex-col gap-3 text-foreground'),
    });
    return (r) => r.el('div', {}, [r.slot()]);
  },
});

export default prototype as Prototype<
  LiquidGlassRadioGroupRootProps,
  LiquidGlassRadioGroupRootExposes
>;
