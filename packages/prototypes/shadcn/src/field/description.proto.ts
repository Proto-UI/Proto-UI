import { definePrototype, tw } from '@proto.ui/core/authoring';
import { asFieldDescription } from '@proto.ui/prototypes-base/field/description/proto';
import { setupShadcnStyleSelection04 } from '../style-scope/authoring';

const fieldDescription = definePrototype({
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
  name: 'shadcn-field-description',
  setup(def) {
    asFieldDescription();
    const style = setupShadcnStyleSelection04(def, 'nova');
    def.rule({
      when: () => true,
      style: tw('block break-words font-normal leading-normal text-muted-foreground'),
    });
    def.rule({
      when: (read) => read.get(style) === 'mira',
      style: tw('text-xs leading-relaxed'),
    });
    def.rule({ when: (read) => read.get(style) === 'lyra', style: tw('text-xs') });
    def.rule({
      when: (read) => read.get(style) !== 'mira' && read.get(style) !== 'lyra',
      style: tw('text-sm'),
    });
    return (r) => r.slot();
  },
});

export default fieldDescription;
