import { definePrototype, tw } from '@proto.ui/core';
import { COMMAND_DISABLED, COMMAND_FOCUS } from '../interactive-surface';
import { FLAT_COMMAND, FLAT_FILL, FLAT_FILL_PRESSED } from '../overlay-surface';
import { TYPE_HEADLINE } from '../type-scale';
import {
  asAlertDialogAction,
  type AlertDialogActionExposes,
} from '@proto.ui/prototypes-base/alert-dialog';
import type { LiquidGlassAlertDialogActionProps, LiquidGlassAlertDialogProminence } from './types';

const FILLS: Record<LiquidGlassAlertDialogProminence, string> = {
  prominent: 'bg-primary text-primary-foreground',
  regular: FLAT_FILL,
  destructive: 'bg-fill text-destructive',
};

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
    const state = behavior.getState!;
    def.feedback.style.use(tw(FLAT_COMMAND, TYPE_HEADLINE));
    (Object.keys(FILLS) as LiquidGlassAlertDialogProminence[]).forEach((variant) => {
      def.rule({
        when: (w) => w.prop('variant').eq(variant),
        intent: (i) => i.feedback.style.use(tw(FILLS[variant])),
      });
    });
    def.rule({
      when: (w) =>
        w.all(
          w.not(w.prop('variant').eq('prominent')),
          w.state(state('pressed')!).eq(true),
          w.state(state('disabled')!).eq(false)
        ),
      intent: (i) => i.feedback.style.use(tw(FLAT_FILL_PRESSED)),
    });
    def.rule({
      when: (w) =>
        w.all(
          w.prop('variant').eq('prominent'),
          w.state(state('pressed')!).eq(true),
          w.state(state('disabled')!).eq(false)
        ),
      intent: (i) => i.feedback.style.use(tw('bg-primary/80')),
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
