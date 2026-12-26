import { definePrototype, tw } from '@proto.ui/core';
import { COMMAND_DISABLED, COMMAND_FOCUS } from '../interactive-surface';
import { pointerForm } from '../control-profile';
import { asHeldDialogPart } from '../held-panel.proto';
import {
  EDGE,
  FILL_DISABLED,
  FILL_FLAT,
  FILL_FLAT_DESTRUCTIVE,
  FILL_FLAT_PRESSED,
  FILL_PROMINENT,
  FILL_PROMINENT_STRONG,
  FLAT_COMMAND,
  FLAT_COMMAND_FINE,
} from '../overlay-surface';
import {
  asAlertDialogAction,
  type AlertDialogActionExposes,
} from '@proto.ui/prototypes-base/alert-dialog';
import type { LiquidGlassAlertDialogActionProps } from './types';

// Family command paint on top of the Liquid Glass Content sheet (no glass-on-glass stacking).
// AlertDialog keeps sole activation and focus ownership.
export default definePrototype<LiquidGlassAlertDialogActionProps, AlertDialogActionExposes>({
  name: 'liquid-glass-alert-dialog-action',
  modules: asAlertDialogAction.modules,
  setup(def) {
    def.props.define({
      variant: {
        type: 'enum',
        options: ['prominent', 'regular', 'destructive'],
        empty: 'fallback',
      },
    });
    def.props.setDefaults({ variant: 'prominent' });
    const behavior = asAlertDialogAction();
    asHeldDialogPart();
    const state = behavior.getState!;
    def.feedback.style.use(tw(FLAT_COMMAND));
    pointerForm(def, FLAT_COMMAND_FINE);
    // On iOS every alert button is grey, including the main action; on macOS prominent is blue.
    def.rule({
      when: (w) => w.not(w.prop('variant').eq('destructive')),
      intent: (i) => i.feedback.style.use(tw(FILL_FLAT)),
    });
    def.rule({
      when: (w) => w.prop('variant').eq('destructive'),
      intent: (i) => i.feedback.style.use(tw(FILL_FLAT_DESTRUCTIVE)),
    });
    def.rule({
      when: (w) =>
        w.all(w.prop('variant').eq('prominent'), w.meta('preference.controlProfile').eq('fine')),
      intent: (i) => i.feedback.style.use(tw(FILL_PROMINENT)),
    });
    def.rule({
      when: (w) =>
        w.all(
          w.any(
            w.not(w.prop('variant').eq('prominent')),
            w.not(w.meta('preference.controlProfile').eq('fine'))
          ),
          w.state(state('pressed')!).eq(true),
          w.state(state('disabled')!).eq(false)
        ),
      intent: (i) => i.feedback.style.use(tw(FILL_FLAT_PRESSED)),
    });
    def.rule({
      when: (w) =>
        w.all(
          w.prop('variant').eq('prominent'),
          w.meta('preference.controlProfile').eq('fine'),
          w.state(state('pressed')!).eq(true),
          w.state(state('disabled')!).eq(false)
        ),
      intent: (i) => i.feedback.style.use(tw('bg-primary/80')),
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
      when: (w) =>
        w.all(
          w.prop('variant').eq('prominent'),
          w.meta('preference.controlProfile').eq('fine'),
          w.meta('preference.contrast').eq('more')
        ),
      intent: (i) => i.feedback.style.use(tw(FILL_PROMINENT_STRONG)),
    });
    def.rule({
      when: (w) => w.state(state('disabled')!).eq(true),
      intent: (i) => i.feedback.style.use(tw(COMMAND_DISABLED, FILL_DISABLED)),
    });
    return behavior.render;
  },
});
