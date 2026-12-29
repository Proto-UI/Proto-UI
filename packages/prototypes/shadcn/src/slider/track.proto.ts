import { definePrototype, tw } from '@proto.ui/core/authoring';
import { asSliderTrack } from '@proto.ui/prototypes-base/slider/track/proto';
import { SHADCN_STYLE_IDS } from '../style-scope/ids';
import { setupScalarSliderStyle04, SCALAR_RAIL } from './scalar-visual';

export default definePrototype({
  name: 'shadcn-slider-track',
  setup(def) {
    const { orientation, disabled } = asSliderTrack();
    const style = setupScalarSliderStyle04(def);
    const rail = def.declareDecoration();
    def.rule({
      when: () => true,
      style: tw('relative block h-3 w-full touch-none select-none'),
    });
    def.rule({
      when: (read) => {
        const s = read.get(style);
        return (
          read.get(orientation) === 'horizontal' &&
          (s === 'vega' || s === 'maia' || s === 'luma' || s === 'rhea' || s === 'new-york-v4')
        );
      },
      style: tw('h-4'),
    });
    def.rule({
      when: (read) => read.get(orientation) === 'vertical',
      style: tw('h-full'),
    });
    def.rule({
      when: (read) => {
        const s = read.get(style);
        return (
          read.get(orientation) === 'vertical' &&
          (s === 'nova' || s === 'lyra' || s === 'mira' || s === 'sera')
        );
      },
      style: tw('w-3'),
    });
    def.rule({
      when: (read) => {
        const s = read.get(style);
        return (
          read.get(orientation) === 'vertical' &&
          (s === 'vega' || s === 'maia' || s === 'luma' || s === 'rhea' || s === 'new-york-v4')
        );
      },
      style: tw('w-4'),
    });
    def.rule({
      when: (read) => read.get(orientation) === 'vertical' && read.get(style) === 'new-york-v4',
      style: tw('min-h-[11rem]'),
    });
    def.rule({
      when: (read) => read.get(orientation) === 'vertical' && read.get(style) !== 'new-york-v4',
      style: tw('min-h-40'),
    });
    def.rule({
      when: (read) => read.get(disabled),
      style: tw('opacity-50'),
    });
    for (let i = 0; i < SHADCN_STYLE_IDS.length; i++) {
      const profile = SHADCN_STYLE_IDS[i]!;
      def.rule({
        target: rail,
        when: (read) => read.get(style) === profile && read.get(orientation) === 'horizontal',
        style: SCALAR_RAIL[profile].horizontal,
      });
      def.rule({
        target: rail,
        when: (read) => read.get(style) === profile && read.get(orientation) === 'vertical',
        style: SCALAR_RAIL[profile].vertical,
      });
    }
    return (r) => r.el('div', {}, [r.decoration(rail), r.slot()]);
  },
});
