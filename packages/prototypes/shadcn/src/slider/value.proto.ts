import { definePrototype, tw } from '@proto.ui/core/authoring';
import { asSliderValue } from '@proto.ui/prototypes-base/slider/value/proto';
import { setupShadcnStyleSelection04 } from '../style-scope/authoring';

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
  name: 'shadcn-slider-value',
  setup(def) {
    const { valueText } = asSliderValue();
    const style = setupShadcnStyleSelection04(def, 'nova');
    def.rule({ when: () => true, style: tw('tabular-nums text-muted-foreground') });
    def.rule({
      when: (read) => {
        const s = read.get(style);
        return s === 'lyra' || s === 'mira';
      },
      style: tw('text-xs'),
    });
    def.rule({
      when: (read) => {
        const s = read.get(style);
        return s !== 'lyra' && s !== 'mira';
      },
      style: tw('text-sm'),
    });
    def.rule({
      when: (read) => read.get(style) === 'mira',
      style: tw('leading-relaxed'),
    });
    return (r) => r.get(valueText);
  },
});
