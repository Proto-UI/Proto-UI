import type { SliderFieldThumbExposes } from '@proto.ui/prototypes-base/slider';
import { definePrototype, type TemplateChild, tw } from '@proto.ui/core';
import { asSliderFieldThumb } from '@proto.ui/prototypes-base/slider';
import { SHADCN_STYLE_IDS } from '../style-scope';
import { SCALAR_THUMB_HIT, type ShadcnSliderPartProps } from './scalar-visual';
import { setupScalarFieldThumbStyle, sliderFieldThumbPaint } from './field-thumb-visual';
export default definePrototype<ShadcnSliderPartProps, SliderFieldThumbExposes>({
  name: 'shadcn-slider-field-thumb',
  modules: asSliderFieldThumb.modules,
  setup(def) {
    const inherited = asSliderFieldThumb();
    const style = setupScalarFieldThumbStyle(def);
    def.feedback.style.use(
      tw(
        'absolute flex items-center justify-center -translate-x-1/2 -translate-y-1/2 outline-none select-none'
      )
    );
    def.rule({
      when: (w) => w.state(inherited.stateHandles!.orientation).eq('horizontal'),
      intent: (i) => i.feedback.style.use(tw('top-1/2')),
    });
    def.rule({
      when: (w) =>
        w.all(
          w.state(inherited.stateHandles!.direction).eq('ltr'),
          w.state(inherited.stateHandles!.orientation).eq('horizontal')
        ),
      intent: (i) => i.feedback.style.use(tw('left-[calc(var(--pui-display-percentage)*1%)]')),
    });
    for (const profile of SHADCN_STYLE_IDS) {
      def.rule({
        when: (w) =>
          w.all(
            w.state(style).eq(profile),
            w.state(inherited.stateHandles!.orientation).eq('horizontal')
          ),
        intent: (i) => i.feedback.style.use(SCALAR_THUMB_HIT[profile].horizontal),
      });
      def.rule({
        when: (w) =>
          w.all(
            w.state(style).eq(profile),
            w.state(inherited.stateHandles!.orientation).eq('vertical')
          ),
        intent: (i) => i.feedback.style.use(SCALAR_THUMB_HIT[profile].vertical),
      });
    }
    def.rule({
      when: (w) => w.state(inherited.stateHandles!.disabled).eq(true),
      intent: (i) => i.feedback.style.use(tw('pointer-events-none')),
    });
    def.rule({
      when: (w) => w.state(inherited.stateHandles!.orientation).eq('vertical'),
      intent: (i) =>
        i.feedback.style.use(
          tw('left-1/2 top-auto bottom-[calc(var(--pui-display-percentage)*1%)] translate-y-1/2')
        ),
    });
    def.rule({
      when: (w) =>
        w.all(
          w.state(inherited.stateHandles!.direction).eq('rtl'),
          w.state(inherited.stateHandles!.orientation).eq('horizontal')
        ),
      intent: (i) =>
        i.feedback.style.use(
          tw('left-auto right-[calc(var(--pui-display-percentage)*1%)] translate-x-1/2')
        ),
    });
    const paint = sliderFieldThumbPaint(def, inherited.stateHandles!, style);
    return (r) => [
      r.decoration(paint),
      inherited.render ? (inherited.render(r) as TemplateChild) : r.slot(),
    ];
  },
});
