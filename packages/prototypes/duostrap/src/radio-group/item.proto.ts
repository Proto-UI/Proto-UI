import { definePrototype, tw } from '@proto.ui/core/authoring';
import { asRadioGroupItem } from '@proto.ui/prototypes-base/radio-group/item/proto';

// Independently expressed Duostrap design-language projection.
// Base retains all semantics; source attribution: ../../THIRD_PARTY_NOTICES.md.
// Item works both as a compact control host (wrapping Indicator paired with an
// external Label) and as a labeled row (wrapping Indicator + caption content).
export default definePrototype({
  name: 'duostrap-radio-group-item',
  setup(def) {
    const { hovered, disabled, focusVisible } = asRadioGroupItem();
    const colorScheme = def.meta.preference('preference.colorScheme');
    def.rule({
      when: () => true,
      style: tw(
        'inline-flex min-h-4 min-w-0 items-center gap-2 rounded-xs font-normal text-[14px] leading-[20px] text-foreground outline-none cursor-pointer transition-[border,box-shadow]'
      ),
    });
    def.rule({
      when: (read) => read.get(hovered) && !read.get(disabled) && read.get(colorScheme) !== 'dark',
      style: tw('text-[#005580]'),
    });
    def.rule({
      when: (read) => read.get(hovered) && !read.get(disabled) && read.get(colorScheme) === 'dark',
      style: tw('text-ring'),
    });
    def.rule({ when: (read) => read.get(disabled), style: tw('opacity-65 cursor-not-allowed') });
    def.rule({
      when: (read) => read.get(focusVisible),
      style: tw(
        'forced-colors-focus-outline shadow-[inset_0_1px_1px_rgb(0_0_0/7.5%),0_0_8px_rgb(82_168_236/60%)] ring-1 ring-ring'
      ),
    });
    return (r) => r.el('div', {}, [r.slot()]);
  },
});
