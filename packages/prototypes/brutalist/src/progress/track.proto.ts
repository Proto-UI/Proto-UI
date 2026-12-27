import { definePrototype, tw } from '@proto.ui/core/authoring';
import { asProgressTrack } from '@proto.ui/prototypes-base/progress/track/proto';

const progressTrack = definePrototype({
  rootSurface: {
    resolution: { kind: 'host' },
    layout: {
      kind: 'explicit',
      targets: {
        react: 'flex',
        vue3: 'flex',
        vue2: 'flex',
        'web-components': 'flex',
        gpui: 'row',
        flutter: 'row',
      },
    },
  },
  name: 'brutalist-progress-track',
  setup(def) {
    asProgressTrack();
    def.rule({
      when: () => true,
      style: tw(
        'relative flex h-4 w-full items-center overflow-hidden rounded-base border-2 border-border bg-secondary-background'
      ),
    });
    return (r) => r.slot();
  },
});

export default progressTrack;
