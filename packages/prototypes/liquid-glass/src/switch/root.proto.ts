import { definePrototype, tw } from '@proto.ui/core/authoring';
import { asSwitchRoot } from '@proto.ui/prototypes-base/switch/root/proto';
import { COMMAND_FOCUS } from '../interactive-surface';
import {
  SHOWN_ON,
  TRACK,
  TRACK_OFF,
  TRACK_OFF_STRONG,
  TRACK_ON,
  TRACK_ON_DISABLED,
  TRACK_ON_STRONG,
} from './paint';

// Base owns the value, the drag preview, activation, cancellation and focus.
const switchRoot = definePrototype({
  name: 'liquid-glass-switch-root',
  setup(def) {
    const { disabled, focusVisible, percentage } = asSwitchRoot();
    const reducedMotion = def.meta.preference('preference.reducedMotion');
    const contrast = def.meta.preference('preference.contrast');

    def.rule({ when: () => true, style: tw(TRACK, TRACK_OFF) });
    def.rule({
      when: (read) => read.get(reducedMotion) === 'reduce',
      style: tw('transition-none'),
    });
    def.rule({ when: (read) => read.get(percentage) >= SHOWN_ON, style: tw(TRACK_ON) });
    def.rule({
      when: (read) => read.get(percentage) < SHOWN_ON && read.get(contrast) === 'more',
      style: tw(TRACK_OFF_STRONG),
    });
    def.rule({
      when: (read) => read.get(percentage) >= SHOWN_ON && read.get(contrast) === 'more',
      style: tw(TRACK_ON_STRONG),
    });
    def.rule({ when: (read) => read.get(focusVisible), style: tw(COMMAND_FOCUS) });
    def.rule({ when: (read) => read.get(disabled), style: tw('cursor-not-allowed') });
    def.rule({
      when: (read) => read.get(disabled) && read.get(percentage) >= SHOWN_ON,
      style: tw(TRACK_ON_DISABLED),
    });

    return (r) => r.el('div', {}, [r.slot()]);
  },
});

export default switchRoot;
