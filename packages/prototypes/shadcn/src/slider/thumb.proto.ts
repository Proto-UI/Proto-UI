import { definePrototype, tw } from '@proto.ui/core/authoring';
import { asSliderThumb } from '@proto.ui/prototypes-base/slider/thumb/proto';
import { SHADCN_STYLE_IDS } from '../style-scope/ids';
import { setupScalarSliderStyle04, SCALAR_THUMB_HIT } from './scalar-visual';
import { sliderThumbPaint } from './paint';

export default definePrototype({
  name: 'shadcn-slider-thumb',
  setup(def) {
    const state = asSliderThumb();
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
      style: tw(
        'left-1/2 top-auto bottom-[calc(var(--pui-display-percentage)*1%)] translate-y-1/2'
      ),
    });
    def.rule({
      when: (read) =>
        read.get(state.direction) === 'rtl' && read.get(state.orientation) === 'horizontal',
      style: tw('left-auto right-[calc(var(--pui-display-percentage)*1%)] translate-x-1/2'),
    });
    const paint = sliderThumbPaint(def, state, style);
    return (r) => r.el('div', {}, [r.decoration(paint), r.slot()]);
  },
});
