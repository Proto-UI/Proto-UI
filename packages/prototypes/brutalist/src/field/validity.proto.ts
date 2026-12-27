import { definePrototype, tw } from '@proto.ui/core/authoring';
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
  name: 'brutalist-field-validity',
  setup(def) {
    asFieldValidity();
    def.rule({
      when: () => true,
      style: tw('block font-sans text-sm font-medium text-muted-foreground'),
    });
    return (r) => r.slot();
  },
});
export default fieldValidity;
