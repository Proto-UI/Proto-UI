import { definePrototype, tw } from '@proto.ui/core/authoring';
import { asSliderLabel } from '@proto.ui/prototypes-base/slider/label/proto';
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
  name: 'shadcn-slider-label',
  setup(def) {
    asSliderLabel();
    const style = setupShadcnStyleSelection04(def, 'nova');
    def.rule({ when: () => true, style: tw('block w-full font-medium') });
    def.rule({
      when: (read) => {
        const s = read.get(style);
        return s === 'lyra' || s === 'mira' || s === 'sera';
      },
      style: tw('text-xs'),
    });
    def.rule({
      when: (read) => {
        const s = read.get(style);
        return s !== 'lyra' && s !== 'mira' && s !== 'sera';
      },
      style: tw('text-sm'),
    });
    def.rule({
      when: (read) => read.get(style) === 'mira',
      style: tw('leading-relaxed'),
    });
    def.rule({
      when: (read) => read.get(style) === 'sera',
      style: tw('font-semibold uppercase tracking-wide'),
    });
    return (r) => r.slot();
  },
});
