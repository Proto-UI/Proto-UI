import { definePrototype, tw } from '@proto.ui/core';
import { COMMAND_DISABLED, COMMAND_FOCUS } from '../interactive-surface';
import { FLAT_COMMAND, FLAT_FILL, FLAT_FILL_PRESSED } from '../overlay-surface';
import { TYPE_HEADLINE } from '../type-scale';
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
    const state = behavior.getState!;
    def.feedback.style.use(tw(FLAT_COMMAND, TYPE_HEADLINE));
    def.feedback.style.use(tw(FLAT_FILL));
    def.rule({
      when: (w) =>
        w.all(w.state(state('pressed')!).eq(true), w.state(state('disabled')!).eq(false)),
      intent: (i) => i.feedback.style.use(tw(FLAT_FILL_PRESSED)),
    });
    def.rule({
      when: (w) => w.state(state('focusVisible')!).eq(true),
      intent: (i) => i.feedback.style.use(tw(COMMAND_FOCUS)),
    });
    def.rule({
      when: (w) => w.state(state('disabled')!).eq(true),
      intent: (i) => i.feedback.style.use(tw(COMMAND_DISABLED)),
    });
    return behavior.render;
  },
});
