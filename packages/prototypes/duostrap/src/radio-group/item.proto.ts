import { definePrototype, tw } from '@proto.ui/core/authoring';
import {
  asRadioGroupItem,
  type RadioGroupItemProps,
  type RadioGroupItemExposes,
} from '@proto.ui/prototypes-base/radio-group';
import { projectBase, useBaseVisual, type BaseStyleHandle } from '../field/base-projection';

// Independently expressed Duostrap design-language projection.
// Base retains all semantics; source attribution: ../../THIRD_PARTY_NOTICES.md.
// Item works both as a compact control host (wrapping Indicator paired with an
// external Label) and as a labeled row (wrapping Indicator + caption content).
const prototype = definePrototype({
  name: 'duostrap-radio-group-item',
  setup(def) {
    const inherited = asRadioGroupItem();
    const state = inherited.stateHandles;
    if (state === undefined) {
      throw new Error('[duostrap-radio-group-item] Base Item state handles required.');
    }
    def.rule({
      when: () => true,
      style: tw(
        'inline-flex min-h-4 min-w-0 items-center gap-2 rounded-xs font-normal text-[14px] leading-[20px] text-foreground outline-none cursor-pointer transition-[border,box-shadow]'
      ),
    });
    useBaseVisual((base) => {
      base.rule({
        when: (w) =>
          w.all(
            w.state(state.hovered).eq(true),
            w.state(state.disabled).eq(false),
            w.not(w.meta('colorScheme').eq('dark'))
          ),
        intent: (i) => i.feedback.style.use(tw('text-[#005580]') as unknown as BaseStyleHandle),
      });
      base.rule({
        when: (w) =>
          w.all(
            w.state(state.hovered).eq(true),
            w.state(state.disabled).eq(false),
            w.meta('colorScheme').eq('dark')
          ),
        intent: (i) => i.feedback.style.use(tw('text-ring') as unknown as BaseStyleHandle),
      });
      base.rule({
        when: (w) => w.state(state.disabled).eq(true),
        intent: (i) =>
          i.feedback.style.use(tw('opacity-65 cursor-not-allowed') as unknown as BaseStyleHandle),
      });
      base.rule({
        when: (w) => w.state(state.focusVisible).eq(true),
        intent: (i) =>
          i.feedback.style.use(
            tw(
              'forced-colors-focus-outline shadow-[inset_0_1px_1px_rgb(0_0_0/7.5%),0_0_8px_rgb(82_168_236/60%)] ring-1 ring-ring'
            ) as unknown as BaseStyleHandle
          ),
      });
    });
    return (r) => r.el('div', {}, [r.slot()]);
  },
});

export default projectBase<RadioGroupItemProps, RadioGroupItemExposes>(
  prototype,
  asRadioGroupItem.modules
);
