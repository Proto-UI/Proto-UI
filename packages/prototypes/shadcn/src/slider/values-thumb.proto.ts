import { definePrototype, tw } from '@proto.ui/core/authoring';
import { asSliderValuesThumb } from '@proto.ui/prototypes-base/slider/values-thumb/proto';
import { SHADCN_STYLE_IDS } from '../style-scope/ids';
import { setupSliderValuesStyle, VALUES_THUMB_HIT, VALUES_THUMB_PAINT } from './values-visual';

export default definePrototype({
  name: 'shadcn-slider-values-thumb',
  setup(def) {
    const state = asSliderValuesThumb();
    const colorScheme = def.meta.preference('preference.colorScheme');
    const style = setupSliderValuesStyle(def);
    const paint = def.declareDecoration();
    def.rule({
      when: () => true,
      style: tw(
        'absolute flex shrink-0 items-center justify-center -translate-x-1/2 -translate-y-1/2 outline-none select-none'
      ),
    });
    def.rule({
      when: (read) => read.get(state.orientation) === 'horizontal',
      style: tw('top-1/2'),
    });
    def.rule({
      when: (read) =>
        read.get(state.direction) === 'ltr' && read.get(state.orientation) === 'horizontal',
      style: tw('left-[calc(var(--pui-percentage)*1%)]'),
    });
    for (let i = 0; i < SHADCN_STYLE_IDS.length; i++) {
      const profile = SHADCN_STYLE_IDS[i]!;
      def.rule({ when: (read) => read.get(style) === profile, style: VALUES_THUMB_HIT[profile] });
    }
    def.rule({
      when: (read) => read.get(state.disabled),
      style: tw('opacity-50 cursor-not-allowed'),
    });
    def.rule({
      when: (read) => read.get(state.orientation) === 'vertical',
      style: tw('left-1/2 top-auto bottom-[calc(var(--pui-percentage)*1%)] translate-y-1/2'),
    });
    def.rule({
      when: (read) => read.get(state.orientation) === 'vertical' && read.get(style) === 'luma',
      style: tw('h-6 w-4'),
    });
    def.rule({
      when: (read) =>
        read.get(state.direction) === 'rtl' && read.get(state.orientation) === 'horizontal',
      style: tw('left-auto right-[calc(var(--pui-percentage)*1%)] translate-x-1/2'),
    });
    for (let i = 0; i < SHADCN_STYLE_IDS.length; i++) {
      const profile = SHADCN_STYLE_IDS[i]!;
      const recipe = VALUES_THUMB_PAINT[profile];
      def.rule({
        when: (read) =>
          read.get(style) === profile &&
          (read.get(state.disabled) ||
            (!read.get(state.focusVisible) &&
              !read.get(state.hovered) &&
              !read.get(state.dragging))),
        style: recipe.rest,
        target: paint,
      });
      // Activity is the sole Root interaction's selected slot, never a second
      // pointer/Trigger owner on Thumb; dragging reuses the active profile's ring.
      def.rule({
        when: (read) =>
          read.get(style) === profile &&
          !read.get(state.disabled) &&
          !read.get(state.focusVisible) &&
          (read.get(state.hovered) || read.get(state.dragging)),
        style: recipe.hover,
        target: paint,
      });
      def.rule({
        when: (read) =>
          read.get(style) === profile && !read.get(state.disabled) && read.get(state.focusVisible),
        style: recipe.focus,
        target: paint,
      });
    }
    def.rule({
      when: (read) => read.get(style) === 'luma' && read.get(state.orientation) === 'vertical',
      style: tw('h-6 w-4'),
      target: paint,
    });
    for (let i = 0; i < SHADCN_STYLE_IDS.length; i++) {
      const profile = SHADCN_STYLE_IDS[i]!;
      if (profile !== 'luma' && profile !== 'rhea') continue;
      def.rule({
        when: (read) => read.get(style) === profile && read.get(colorScheme) !== 'dark',
        style: tw('bg-clip-padding'),
        target: paint,
      });
      def.rule({
        when: (read) =>
          read.get(style) === profile &&
          read.get(colorScheme) === 'dark' &&
          (read.get(state.disabled) ||
            (!read.get(state.focusVisible) &&
              !read.get(state.hovered) &&
              !read.get(state.dragging))),
        style: tw('ring-border'),
        target: paint,
      });
    }
    return (r) => r.el('div', {}, [r.decoration(paint), r.slot()]);
  },
});
