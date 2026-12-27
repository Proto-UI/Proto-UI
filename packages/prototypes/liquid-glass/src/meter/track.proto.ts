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
  name: 'liquid-glass-meter-track',
  setup(def) {
    asMeterTrack();
    // Meter is a content-layer gauge; Track has no material owner.
    def.rule({
      when: () => true,
      style: tw(
        'block h-2.5 w-full overflow-hidden rounded-full border border-border bg-muted text-foreground shadow-inner'
      ),
    });
    return (r) => r.slot();
  },
});

export default meterTrack;
