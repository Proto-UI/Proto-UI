import { definePrototype, tw } from '@proto.ui/core/authoring';
import { asSliderValuesIndicator } from '@proto.ui/prototypes-base/slider/values-indicator/proto';
import { SHADCN_STYLE_IDS } from '../style-scope/ids';
import { setupSliderValuesStyle, VALUES_RANGE } from './values-visual';

export default definePrototype({
  name: 'shadcn-slider-values-indicator',
  setup(def) {
    const state = asSliderValuesIndicator();
    const style = setupSliderValuesStyle(def);
    def.rule({
      when: () => true,
      style: tw('pointer-events-none absolute -translate-y-1/2 bg-primary select-none'),
    });
    def.rule({
      when: (read) => read.get(state.orientation) === 'horizontal',
      style: tw('top-1/2'),
    });
    def.rule({
      when: (read) =>
        read.get(state.direction) === 'ltr' && read.get(state.orientation) === 'horizontal',
      style: tw('left-[calc(var(--pui-start-percentage)*1%)]'),
    });
    def.rule({
      when: (read) => read.get(state.orientation) === 'vertical',
      style: tw(
        'left-1/2 top-auto bottom-[calc(var(--pui-start-percentage)*1%)] -translate-x-1/2 translate-y-0'
      ),
    });
    for (let i = 0; i < SHADCN_STYLE_IDS.length; i++) {
      const profile = SHADCN_STYLE_IDS[i]!;
      const recipe = VALUES_RANGE[profile];
      def.rule({
        when: (read) => read.get(style) === profile && read.get(state.orientation) === 'horizontal',
        style: recipe.horizontal,
      });
      def.rule({
        when: (read) => read.get(style) === profile && read.get(state.orientation) === 'vertical',
        style: recipe.vertical,
      });
    }
    def.rule({
      when: (read) =>
        read.get(state.direction) === 'rtl' && read.get(state.orientation) === 'horizontal',
      style: tw('left-auto right-[calc(var(--pui-start-percentage)*1%)]'),
    });
    return (r) => r.el('div', {}, [r.slot()]);
  },
});
