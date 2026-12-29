import { tw, type Definition, type DerivedHandle } from '@proto.ui/core/authoring';
import type { SliderThumbHookResult } from '@proto.ui/prototypes-base/slider/thumb/proto';
import { SHADCN_STYLE_IDS, type ShadcnStyleId } from '../style-scope/ids';
import { SCALAR_THUMB_PAINT, SCALAR_LUMA_VERTICAL_PAINT } from './scalar-visual';

// The styled decoration is passive and has no input, role, focus or event
// owner. Rules observe the Base Thumb facts and the owned style selection
// directly, so no manual watch or lifecycle unsubscription is needed.
export function sliderThumbPaint(
  def: Definition,
  state: SliderThumbHookResult,
  style: DerivedHandle<ShadcnStyleId>
) {
  const paint = def.declareDecoration();
  const colorScheme = def.meta.preference('preference.colorScheme');
  const axes = ['horizontal', 'vertical'] as const;
  for (let i = 0; i < SHADCN_STYLE_IDS.length; i++) {
    const profile = SHADCN_STYLE_IDS[i]!;
    for (let a = 0; a < axes.length; a++) {
      const axis = axes[a]!;
      const recipe =
        profile === 'luma' && axis === 'vertical'
          ? SCALAR_LUMA_VERTICAL_PAINT
          : SCALAR_THUMB_PAINT[profile];
      def.rule({
        target: paint,
        when: (read) =>
          read.get(style) === profile &&
          read.get(state.orientation) === axis &&
          (read.get(state.disabled) ||
            (!read.get(state.focusVisible) &&
              !read.get(state.hovered) &&
              !read.get(state.pressed))),
        style: recipe.rest,
      });
      def.rule({
        target: paint,
        when: (read) =>
          read.get(style) === profile &&
          read.get(state.orientation) === axis &&
          !read.get(state.disabled) &&
          !read.get(state.focusVisible) &&
          (read.get(state.hovered) || read.get(state.pressed)),
        style: recipe.hover,
      });
      def.rule({
        target: paint,
        when: (read) =>
          read.get(style) === profile &&
          read.get(state.orientation) === axis &&
          !read.get(state.disabled) &&
          read.get(state.focusVisible),
        style: recipe.focus,
      });
    }
    if (profile === 'luma' || profile === 'rhea') {
      def.rule({
        target: paint,
        when: (read) => read.get(style) === profile && read.get(colorScheme) !== 'dark',
        style: tw('bg-clip-padding'),
      });
      def.rule({
        target: paint,
        when: (read) =>
          read.get(style) === profile &&
          read.get(colorScheme) === 'dark' &&
          (read.get(state.disabled) ||
            (!read.get(state.focusVisible) &&
              !read.get(state.hovered) &&
              !read.get(state.pressed))),
        style: tw('ring-border'),
      });
    }
  }
  return paint;
}
