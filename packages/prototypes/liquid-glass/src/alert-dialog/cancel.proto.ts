import { definePrototype, tw } from '@proto.ui/core';
import { COMMAND_DISABLED, COMMAND_FOCUS } from '../interactive-surface';
import { pointerForm } from '../control-profile';
import { asHeldDialogPart } from '../held-panel.proto';
import {
  EDGE,
  FILL_DISABLED,
  FILL_FLAT,
  FILL_FLAT_PRESSED,
  FLAT_COMMAND,
  FLAT_COMMAND_FINE,
} from '../overlay-surface';
import {
  asAlertDialogCancel,
  type AlertDialogCancelProps,
  type AlertDialogCancelExposes,
} from '@proto.ui/prototypes-base/alert-dialog';

// Family command paint on top of the Liquid Glass Content sheet (no glass-on-glass stacking).
// AlertDialog keeps sole activation and focus ownership.
export default definePrototype<AlertDialogCancelProps, AlertDialogCancelExposes>({
  name: 'liquid-glass-alert-dialog-cancel',
  modules: asAlertDialogCancel.modules,
  setup(def) {
    const behavior = asAlertDialogCancel();
    asHeldDialogPart();
    const state = behavior.getState!;
    def.feedback.style.use(tw(FLAT_COMMAND));
    pointerForm(def, FLAT_COMMAND_FINE);
    def.feedback.style.use(tw(FILL_FLAT));
    def.rule({
      when: (w) =>
        w.all(w.state(state('pressed')!).eq(true), w.state(state('disabled')!).eq(false)),
      intent: (i) => i.feedback.style.use(tw(FILL_FLAT_PRESSED)),
    });
    // The glass draws its own edge. Without it the shape needs a line.
    def.rule({
      when: (w) =>
        w.any(
          w.meta('preference.contrast').eq('more'),
          w.meta('preference.forcedColors').eq('active')
        ),
      intent: (i) => i.feedback.style.use(tw(EDGE)),
    });
    def.rule({
      when: (w) => w.state(state('focusVisible')!).eq(true),
      intent: (i) => i.feedback.style.use(tw(COMMAND_FOCUS)),
    });
    def.rule({
      when: (w) => w.state(state('disabled')!).eq(true),
      intent: (i) => i.feedback.style.use(tw(COMMAND_DISABLED, FILL_DISABLED)),
    });
    return behavior.render;
  },
});
