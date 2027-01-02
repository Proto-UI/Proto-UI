import { definePrototype, tw } from '@proto.ui/core/authoring';
import { asSliderValuesTrack } from '@proto.ui/prototypes-base/slider/values-track/proto';
import { SHADCN_STYLE_IDS } from '../style-scope/ids';
import { setupSliderValuesStyle, VALUES_RAIL } from './values-visual';

export default definePrototype({
  name: 'shadcn-slider-values-track',
  setup(def) {
    const state = asSliderValuesTrack();
    const style = setupSliderValuesStyle(def);
    const rail = def.declareDecoration();
    // Family rail paint; the inherited Values Track owns the shared AxisInput lease.
    def.rule({ when: () => true, style: tw('relative block h-3 w-full touch-none select-none') });
    def.rule({
      when: (read) =>
        read.get(state.orientation) === 'horizontal' &&
        (read.get(style) === 'vega' ||
          read.get(style) === 'maia' ||
          read.get(style) === 'luma' ||
          read.get(style) === 'rhea' ||
          read.get(style) === 'new-york-v4'),
      style: tw('h-4'),
    });
    def.rule({
      when: (read) => read.get(state.orientation) === 'vertical',
      style: tw('h-full min-h-40 w-3'),
    });
    def.rule({
      when: (read) =>
        read.get(state.orientation) === 'vertical' &&
        (read.get(style) === 'vega' ||
          read.get(style) === 'maia' ||
          read.get(style) === 'luma' ||
          read.get(style) === 'rhea' ||
          read.get(style) === 'new-york-v4'),
      style: tw('w-4'),
    });
    def.rule({
      when: (read) =>
        read.get(state.orientation) === 'vertical' && read.get(style) === 'new-york-v4',
      style: tw('min-h-[11rem]'),
    });
    def.rule({ when: (read) => read.get(state.disabled), style: tw('opacity-50') });
    for (let i = 0; i < SHADCN_STYLE_IDS.length; i++) {
      const profile = SHADCN_STYLE_IDS[i]!;
      const recipe = VALUES_RAIL[profile];
      def.rule({
        when: (read) => read.get(style) === profile && read.get(state.orientation) === 'horizontal',
        style: recipe.horizontal,
        target: rail,
      });
      def.rule({
        when: (read) => read.get(style) === profile && read.get(state.orientation) === 'vertical',
        style: recipe.vertical,
        target: rail,
      });
    }
    return (r) => r.el('div', {}, [r.decoration(rail), r.slot()]);
  },
});
