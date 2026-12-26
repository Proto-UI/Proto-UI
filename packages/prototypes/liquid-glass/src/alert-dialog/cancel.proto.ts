import { definePrototype, tw } from '@proto.ui/core/authoring';
import { COMMAND_DISABLED, COMMAND_FOCUS } from '../interactive-surface';
import { asHeldDialogPart } from '../held-panel.proto';
import {
  EDGE,
  FILL_DISABLED,
  FILL_FLAT,
  FILL_FLAT_PRESSED,
  FLAT_COMMAND,
  FLAT_COMMAND_FINE,
} from '../overlay-surface';
import { asAlertDialogCancel } from '@proto.ui/prototypes-base/alert-dialog/authoring';

const alertDialogCancel = definePrototype({
  name: 'liquid-glass-alert-dialog-cancel',
  setup(def) {
    const { disabled, pressed, focusVisible } = asAlertDialogCancel();
    asHeldDialogPart();
    const profile = def.meta.preference('preference.controlProfile');
    const contrast = def.meta.preference('preference.contrast');
    const forced = def.meta.preference('preference.forcedColors');
    def.rule({ when: () => true, style: tw(FLAT_COMMAND) });
    def.rule({ when: (read) => read.get(profile) === 'fine', style: tw(FLAT_COMMAND_FINE) });
    def.rule({ when: () => true, style: tw(FILL_FLAT) });
    def.rule({
      when: (read) => read.get(pressed) && !read.get(disabled),
      style: tw(FILL_FLAT_PRESSED),
    });
    def.rule({
      when: (read) => read.get(contrast) === 'more' || read.get(forced) === 'active',
      style: tw(EDGE),
    });
    def.rule({ when: (read) => read.get(focusVisible), style: tw(COMMAND_FOCUS) });
    def.rule({ when: (read) => read.get(disabled), style: tw(COMMAND_DISABLED, FILL_DISABLED) });
    return (r) => r.el('div', {}, [r.slot()]);
  },
});

export default alertDialogCancel;
