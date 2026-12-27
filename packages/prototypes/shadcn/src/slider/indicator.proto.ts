import { definePrototype, tw } from '@proto.ui/core/authoring';
import { asSliderIndicator } from '@proto.ui/prototypes-base/slider/indicator/proto';
import { SHADCN_STYLE_IDS } from '../style-scope/ids';
import { setupShadcnStyleSelection04 } from '../style-scope/authoring';
import { SCALAR_RANGE } from './scalar-range';

export default definePrototype({
  rootSurface: {
    resolution: { kind: 'host' },
    layout: {
      kind: 'explicit',
      targets: {
        react: 'block',
        vue3: 'block',
        vue2: 'block',
        'web-components': 'block',
        gpui: 'box',
        flutter: 'box',
      },
    },
  },
  name: 'shadcn-slider-indicator',
  setup(def) {
    const { orientation, direction } = asSliderIndicator();
    const style = setupShadcnStyleSelection04(def, 'nova');
    def.rule({
      when: () => true,
      style: tw('pointer-events-none absolute bg-primary'),
    });
    def.rule({
      when: (read) => read.get(orientation) === 'horizontal' && read.get(direction) === 'ltr',
      style: tw('left-0 top-1/2 -translate-y-1/2 w-[calc(var(--pui-display-percentage)*1%)]'),
    });
    def.rule({
      when: (read) => read.get(orientation) === 'horizontal' && read.get(direction) === 'rtl',
      style: tw(
        'left-auto right-0 top-1/2 -translate-y-1/2 w-[calc(var(--pui-display-percentage)*1%)]'
      ),
    });
    def.rule({
      when: (read) => read.get(orientation) === 'vertical',
      style: tw(
        'left-1/2 top-auto bottom-0 h-[calc(var(--pui-display-percentage)*1%)] -translate-x-1/2 translate-y-0'
      ),
    });
    for (let i = 0; i < SHADCN_STYLE_IDS.length; i++) {
      const profile = SHADCN_STYLE_IDS[i]!;
      def.rule({
        when: (read) => read.get(style) === profile && read.get(orientation) === 'horizontal',
        style: tw(SCALAR_RANGE[profile].horizontal),
      });
      def.rule({
        when: (read) => read.get(style) === profile && read.get(orientation) === 'vertical',
        style: tw(SCALAR_RANGE[profile].vertical),
      });
    }
    return (r) => r.slot();
  },
});
