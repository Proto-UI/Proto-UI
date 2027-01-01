import { asFieldSwitch } from '@proto.ui/prototypes-base/field/switch/proto';
import type { Prototype } from '@proto.ui/core/authoring';
import { definePrototype, tw } from '@proto.ui/core/authoring';
import { type FieldSwitchExposes, type FieldSwitchProps } from '@proto.ui/prototypes-base/field';
import { COMMAND_FOCUS } from '../interactive-surface';
import {
  SHOWN_ON,
  TRACK,
  TRACK_OFF,
  TRACK_OFF_STRONG,
  TRACK_ON,
  TRACK_ON_DISABLED,
  TRACK_ON_STRONG,
} from '../switch/paint';

import { FIELD_INVALID } from '../content-surface';
import type { LiquidGlassSwitchRootProps } from '../switch/types';

export type LiquidGlassFieldSwitchProps = FieldSwitchProps & LiquidGlassSwitchRootProps;
export type LiquidGlassFieldSwitchExposes = FieldSwitchExposes;

// Use the exact public semantic composition. An ordinary Switch substitution
// would lose the optional Field control lease, policies, reporting and label
// pairing; no second Switch or Field hook is installed for presentation.
const prototype = definePrototype({
  name: 'liquid-glass-field-switch',
  setup(def) {
    const { disabled, focusVisible, percentage, invalid } = asFieldSwitch();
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
    def.rule({ when: (r) => r.get(invalid), style: tw(FIELD_INVALID) });
    def.rule({ when: (read) => read.get(focusVisible), style: tw(COMMAND_FOCUS) });
    def.rule({ when: (read) => read.get(disabled), style: tw('cursor-not-allowed') });
    def.rule({
      when: (read) => read.get(disabled) && read.get(percentage) >= SHOWN_ON,
      style: tw(TRACK_ON_DISABLED),
    });

    return (r) => r.el('div', {}, [r.slot()]);
  },
});

export default prototype as Prototype<LiquidGlassFieldSwitchProps, LiquidGlassFieldSwitchExposes>;
