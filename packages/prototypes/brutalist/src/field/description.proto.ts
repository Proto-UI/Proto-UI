import { definePrototype, tw } from '@proto.ui/core/authoring';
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
  name: 'brutalist-field-description',
  setup(def) {
    asFieldDescription();
    def.rule({
      when: () => true,
      style: tw(
        'block font-sans text-sm font-medium leading-relaxed text-muted-foreground break-words'
      ),
    });
    return (r) => r.slot();
  },
});

export default fieldDescription;
