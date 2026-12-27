import { definePrototype, tw } from '@proto.ui/core/authoring';
import { asMeterTrack } from '@proto.ui/prototypes-base/meter/track/proto';

const meterTrack = definePrototype({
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
  name: 'brutalist-meter-track',
  setup(def) {
    asMeterTrack();
    def.rule({
      when: () => true,
      style: tw(
        'block h-4 w-full overflow-hidden rounded-base border-2 border-black bg-secondary-background'
      ),
    });
    return (r) => r.slot();
  },
});

export default meterTrack;
