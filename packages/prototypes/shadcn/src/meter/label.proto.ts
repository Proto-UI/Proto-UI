import { definePrototype, tw } from '@proto.ui/core/authoring';
import { asMeterLabel } from '@proto.ui/prototypes-base/meter/label/proto';
import { setupShadcnStyleSelection04 } from '../style-scope/authoring';

const meterLabel = definePrototype({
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
  name: 'shadcn-meter-label',
  setup(def) {
    asMeterLabel();
    const style = setupShadcnStyleSelection04(def, 'luma');
    def.rule({
      when: (read) => read.get(style) === 'lyra',
      style: tw('text-xs'),
    });
    def.rule({
      when: (read) => read.get(style) === 'mira',
      style: tw('text-xs leading-relaxed font-medium'),
    });
    def.rule({
      when: (read) => read.get(style) === 'sera',
      style: tw('text-xs font-semibold tracking-wide uppercase'),
    });
    def.rule({
      when: (read) =>
        read.get(style) !== 'lyra' && read.get(style) !== 'mira' && read.get(style) !== 'sera',
      style: tw('text-sm font-medium'),
    });
    return (r) => r.slot();
  },
});

export default meterLabel;
