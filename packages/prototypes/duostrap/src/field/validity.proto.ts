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
  name: 'duostrap-field-validity',
  setup(def) {
    asFieldValidity();
    def.rule({
      when: () => true,
      style: tw('block text-[14px] leading-[20px] text-muted-foreground'),
    });
    return (r) => r.slot();
  },
});
export default fieldValidity;
