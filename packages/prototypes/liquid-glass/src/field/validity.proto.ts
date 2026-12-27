import { definePrototype, tw } from '@proto.ui/core/authoring';
import { TYPE_FOOTNOTE } from '../type-scale';
import { asFieldValidity } from '@proto.ui/prototypes-base/field/validity/proto';

const fieldValidity = definePrototype({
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
  name: 'liquid-glass-field-validity',
  setup(def) {
    asFieldValidity();
    def.rule({ when: () => true, style: tw(`block px-1 ${TYPE_FOOTNOTE} text-muted-foreground`) });
    return (r) => r.slot();
  },
});
export default fieldValidity;
