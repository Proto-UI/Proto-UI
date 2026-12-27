import { definePrototype, tw } from '@proto.ui/core/authoring';
import { asProgressLabel } from '@proto.ui/prototypes-base/progress/label/proto';

const progressLabel = definePrototype({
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
  name: 'liquid-glass-progress-label',
  setup(def) {
    asProgressLabel();
    def.rule({
      when: () => true,
      style: tw('font-sans text-sm font-medium text-foreground'),
    });
    return (r) => r.slot();
  },
});

export default progressLabel;
