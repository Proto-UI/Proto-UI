import { tw, type Definition, type DerivedHandle } from '@proto.ui/core/authoring';
import type { SliderThumbHookResult } from '@proto.ui/prototypes-base/slider/thumb/proto';
import { SHADCN_STYLE_IDS, type ShadcnStyleId } from '../style-scope/ids';
import {
  SCALAR_LUMA_VERTICAL_PAINT,
  SCALAR_THUMB_HIT,
  SCALAR_THUMB_PAINT,
  setupScalarSliderStyle04,
} from './scalar-visual';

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

/** Places a scalar Thumb on its rail and paints it. The result is the painted decoration. */
export function setupScalarThumb(def: Definition, state: SliderThumbHookResult) {
  const style = setupScalarSliderStyle04(def);
  def.rule({
    when: () => true,
    style: tw(
      'absolute flex items-center justify-center -translate-x-1/2 -translate-y-1/2 outline-none select-none'
    ),
  });
  def.rule({
    when: (read) => read.get(state.orientation) === 'horizontal',
    style: tw('top-1/2'),
  });
  def.rule({
    when: (read) =>
      read.get(state.direction) === 'ltr' && read.get(state.orientation) === 'horizontal',
    style: tw('left-[calc(var(--pui-display-percentage)*1%)]'),
  });
  for (let i = 0; i < SHADCN_STYLE_IDS.length; i++) {
    const profile = SHADCN_STYLE_IDS[i]!;
    def.rule({
      when: (read) => read.get(style) === profile && read.get(state.orientation) === 'horizontal',
      style: SCALAR_THUMB_HIT[profile].horizontal,
    });
    def.rule({
      when: (read) => read.get(style) === profile && read.get(state.orientation) === 'vertical',
      style: SCALAR_THUMB_HIT[profile].vertical,
    });
  }
  def.rule({
    when: (read) => read.get(state.disabled),
    style: tw('pointer-events-none'),
  });
  def.rule({
    when: (read) => read.get(state.orientation) === 'vertical',
    style: tw('left-1/2 top-auto bottom-[calc(var(--pui-display-percentage)*1%)] translate-y-1/2'),
  });
  def.rule({
    when: (read) =>
      read.get(state.direction) === 'rtl' && read.get(state.orientation) === 'horizontal',
    style: tw('left-auto right-[calc(var(--pui-display-percentage)*1%)] translate-x-1/2'),
  });
  return sliderThumbPaint(def, state, style);
}
