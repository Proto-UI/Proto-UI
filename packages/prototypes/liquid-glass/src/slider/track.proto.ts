import { definePrototype, tw } from '@proto.ui/core/authoring';
import { asSliderTrack } from '@proto.ui/prototypes-base/slider/track/proto';
import { RAIL, RAIL_VERTICAL, TRACK, TRACK_VERTICAL } from './knob-tokens';

export default definePrototype({
  name: 'liquid-glass-slider-track',
  setup(def) {
    const { orientation } = asSliderTrack();
    def.rule({ when: () => true, style: tw(TRACK) });
    def.rule({
      when: (read) => read.get(orientation) === 'vertical',
      style: tw(TRACK_VERTICAL),
    });
    const rail = def.declareDecoration();
    def.rule({ when: () => true, target: rail, style: tw(RAIL) });
    def.rule({
      when: (read) => read.get(orientation) === 'vertical',
      target: rail,
      style: tw(RAIL_VERTICAL),
    });
    return (r) => r.el('div', {}, [r.decoration(rail), r.slot()]);
  },
});
