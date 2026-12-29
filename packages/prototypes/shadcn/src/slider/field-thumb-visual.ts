import {
  tw,
  type BorrowedStateHandle,
  type ObservedStateHandle,
  type OwnedStateHandle,
  type DefHandle,
} from '@proto.ui/core';
import type { SliderPartProps } from '@proto.ui/prototypes-base/slider/thumb/proto';
import { setupShadcnStyleSelection, SHADCN_STYLE_IDS, type ShadcnStyleId } from '../style-scope';
import {
  SCALAR_THUMB_PAINT,
  SCALAR_LUMA_VERTICAL_PAINT,
  type ShadcnSliderPartProps,
} from './scalar-visual';

// Base Field Thumb stays in the 0.3 form until Field itself moves, so its scalar
// paint keeps the borrowed-state Rule form instead of the 0.4 authoring rules.
export function setupScalarFieldThumbStyle<
  Props extends ShadcnSliderPartProps,
  Exposes = Record<string, unknown>,
>(def: DefHandle<Props, Exposes>) {
  return setupShadcnStyleSelection(def, 'nova');
}

type SliderFieldThumbState = {
  disabled: BorrowedStateHandle<boolean, SliderPartProps>;
  hovered: BorrowedStateHandle<boolean, SliderPartProps>;
  pressed: ObservedStateHandle<boolean, SliderPartProps>;
  focusVisible: ObservedStateHandle<boolean, SliderPartProps>;
  orientation: BorrowedStateHandle<string, SliderPartProps>;
};

export function sliderFieldThumbPaint<Exposes>(
  def: DefHandle<ShadcnSliderPartProps, Exposes>,
  state: SliderFieldThumbState,
  style: OwnedStateHandle<ShadcnStyleId>
) {
  const paint = def.feedback.style.declareDecoration();
  for (const profile of SHADCN_STYLE_IDS) {
    for (const axis of ['horizontal', 'vertical'] as const) {
      const recipe =
        profile === 'luma' && axis === 'vertical'
          ? SCALAR_LUMA_VERTICAL_PAINT
          : SCALAR_THUMB_PAINT[profile];
      def.rule({
        when: (w) =>
          w.all(
            w.state(style).eq(profile),
            w.state(state.orientation).eq(axis),
            w.any(
              w.state(state.disabled).eq(true),
              w.all(
                w.state(state.focusVisible).eq(false),
                w.state(state.hovered).eq(false),
                w.state(state.pressed).eq(false)
              )
            )
          ),
        intent: (i) => i.feedback.style.to(paint).use(recipe.rest),
      });
      def.rule({
        when: (w) =>
          w.all(
            w.state(style).eq(profile),
            w.state(state.orientation).eq(axis),
            w.state(state.disabled).eq(false),
            w.state(state.focusVisible).eq(false),
            w.any(w.state(state.hovered).eq(true), w.state(state.pressed).eq(true))
          ),
        intent: (i) => i.feedback.style.to(paint).use(recipe.hover),
      });
      def.rule({
        when: (w) =>
          w.all(
            w.state(style).eq(profile),
            w.state(state.orientation).eq(axis),
            w.state(state.disabled).eq(false),
            w.state(state.focusVisible).eq(true)
          ),
        intent: (i) => i.feedback.style.to(paint).use(recipe.focus),
      });
    }
    if (profile === 'luma' || profile === 'rhea') {
      def.rule({
        when: (w) => w.all(w.state(style).eq(profile), w.not(w.meta('colorScheme').eq('dark'))),
        intent: (i) => i.feedback.style.to(paint).use(tw('bg-clip-padding')),
      });
      def.rule({
        when: (w) =>
          w.all(
            w.state(style).eq(profile),
            w.meta('colorScheme').eq('dark'),
            w.any(
              w.state(state.disabled).eq(true),
              w.all(
                w.state(state.focusVisible).eq(false),
                w.state(state.hovered).eq(false),
                w.state(state.pressed).eq(false)
              )
            )
          ),
        intent: (i) => i.feedback.style.to(paint).use(tw('ring-border')),
      });
    }
  }
  return paint;
}
