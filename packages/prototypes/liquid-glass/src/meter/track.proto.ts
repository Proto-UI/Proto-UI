import { definePrototype, tw } from '@proto.ui/core/authoring';
import { asMeterTrack } from '@proto.ui/prototypes-base/meter/track/proto';

const meterTrack = definePrototype({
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
    return (r) => r.el('div', {}, [r.slot()]);
  },
});

export default meterTrack;
