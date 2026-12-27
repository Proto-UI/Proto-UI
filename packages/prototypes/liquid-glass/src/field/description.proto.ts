import { definePrototype, tw } from '@proto.ui/core/authoring';
import { TYPE_FOOTNOTE } from '../type-scale';
import { asFieldDescription } from '@proto.ui/prototypes-base/field/description/proto';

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
  name: 'liquid-glass-field-description',
  setup(def) {
    asFieldDescription();
    def.rule({
      when: () => true,
      style: tw(`block px-1 ${TYPE_FOOTNOTE} text-muted-foreground break-words`),
    });
    return (r) => r.slot();
  },
});

export default fieldDescription;
