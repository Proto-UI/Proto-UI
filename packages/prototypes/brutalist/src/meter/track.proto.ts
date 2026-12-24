import { definePrototype, tw } from '@proto.ui/core/authoring';
import { asMeterTrack } from '@proto.ui/prototypes-base/meter/track/proto';

const meterTrack = definePrototype({
  name: 'brutalist-meter-track',
  setup(def) {
    asMeterTrack();
    def.rule({
      when: () => true,
      style: tw(
        'block h-4 w-full overflow-hidden rounded-base border-2 border-black bg-secondary-background'
      ),
    });
    return (r) => r.el('div', {}, [r.slot()]);
  },
});

export default meterTrack;
