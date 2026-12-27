import { definePrototype, tw } from '@proto.ui/core';
import type { ShadcnStyleId } from '../style-scope';
import {
  asSliderValuesThumb,
  type SliderValuesThumbExposes,
} from '@proto.ui/prototypes-base/slider';
import {
  setupSliderValuesStyle,
  VALUES_THUMB_HIT,
  VALUES_THUMB_PAINT,
  type ShadcnSliderValuesPartProps,
} from './values-visual';

export default definePrototype<ShadcnSliderValuesPartProps, SliderValuesThumbExposes>({
  rootSurface: {
    resolution: { kind: 'host' },
    layout: {
      kind: 'explicit',
      targets: {
        react: 'flex',
        vue3: 'flex',
        vue2: 'flex',
        'web-components': 'flex',
        gpui: 'row',
        flutter: 'row',
      },
    },
  },
  name: 'shadcn-slider-values-thumb',
  setup(def) {
    const inherited = asSliderValuesThumb();
    const state = inherited.stateHandles!;
    const style = setupSliderValuesStyle(def);
    const paint = def.feedback.style.declareDecoration();
    def.feedback.style.use(
      tw(
        'absolute flex shrink-0 items-center justify-center -translate-x-1/2 -translate-y-1/2 outline-none select-none'
      )
    );
    def.rule({
      when: (w) => w.state(state.orientation).eq('horizontal'),
      intent: (i) => i.feedback.style.use(tw('top-1/2')),
    });
    def.rule({
      when: (w) =>
        w.all(w.state(state.direction).eq('ltr'), w.state(state.orientation).eq('horizontal')),
      intent: (i) => i.feedback.style.use(tw('left-[calc(var(--pui-percentage)*1%)]')),
    });
    for (const [id, recipe] of Object.entries(VALUES_THUMB_HIT) as [
      ShadcnStyleId,
      (typeof VALUES_THUMB_HIT)[ShadcnStyleId],
    ][])
      def.rule({
        when: (w) => w.state(style).eq(id),
        intent: (i) => i.feedback.style.use(recipe),
      });
    def.rule({
      when: (w) => w.state(state.disabled).eq(true),
      intent: (i) => i.feedback.style.use(tw('opacity-50 cursor-not-allowed')),
    });
    def.rule({
      when: (w) => w.state(state.orientation).eq('vertical'),
      intent: (i) =>
        i.feedback.style.use(
          tw('left-1/2 top-auto bottom-[calc(var(--pui-percentage)*1%)] translate-y-1/2')
        ),
    });
    def.rule({
      when: (w) => w.all(w.state(state.orientation).eq('vertical'), w.state(style).eq('luma')),
      intent: (i) => i.feedback.style.use(tw('h-6 w-4')),
    });
    def.rule({
      when: (w) =>
        w.all(w.state(state.direction).eq('rtl'), w.state(state.orientation).eq('horizontal')),
      intent: (i) =>
        i.feedback.style.use(
          tw('left-auto right-[calc(var(--pui-percentage)*1%)] translate-x-1/2')
        ),
    });
    for (const [id, recipe] of Object.entries(VALUES_THUMB_PAINT) as [
      ShadcnStyleId,
      (typeof VALUES_THUMB_PAINT)[ShadcnStyleId],
    ][]) {
      def.rule({
        when: (w) =>
          w.all(
            w.state(style).eq(id),
            w.any(
              w.state(state.disabled).eq(true),
              w.all(
                w.state(state.focusVisible).eq(false),
                w.state(state.hovered).eq(false),
                w.state(state.dragging).eq(false)
              )
            )
          ),
        intent: (i) => i.feedback.style.to(paint).use(recipe.rest),
      });
      // Activity is the sole Root interaction's selected slot, never a second
      // pointer/Trigger owner on Thumb; dragging reuses the active profile's ring.
      def.rule({
        when: (w) =>
          w.all(
            w.state(style).eq(id),
            w.state(state.disabled).eq(false),
            w.state(state.focusVisible).eq(false),
            w.any(w.state(state.hovered).eq(true), w.state(state.dragging).eq(true))
          ),
        intent: (i) => i.feedback.style.to(paint).use(recipe.hover),
      });
      def.rule({
        when: (w) =>
          w.all(
            w.state(style).eq(id),
            w.state(state.disabled).eq(false),
            w.state(state.focusVisible).eq(true)
          ),
        intent: (i) => i.feedback.style.to(paint).use(recipe.focus),
      });
    }
    def.rule({
      when: (w) => w.all(w.state(style).eq('luma'), w.state(state.orientation).eq('vertical')),
      intent: (i) => i.feedback.style.to(paint).use(tw('h-6 w-4')),
    });
    for (const id of ['luma', 'rhea'] as const) {
      def.rule({
        when: (w) => w.all(w.state(style).eq(id), w.not(w.meta('colorScheme').eq('dark'))),
        intent: (i) => i.feedback.style.to(paint).use(tw('bg-clip-padding')),
      });
      def.rule({
        when: (w) =>
          w.all(
            w.state(style).eq(id),
            w.meta('colorScheme').eq('dark'),
            w.any(
              w.state(state.disabled).eq(true),
              w.all(
                w.state(state.focusVisible).eq(false),
                w.state(state.hovered).eq(false),
                w.state(state.dragging).eq(false)
              )
            )
          ),
        intent: (i) => i.feedback.style.to(paint).use(tw('ring-border')),
      });
    }
    return (r) => {
      const content = inherited.render!(r);
      return Array.isArray(content)
        ? [r.decoration(paint), ...content]
        : [r.decoration(paint), content];
    };
  },
});
