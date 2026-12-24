import { definePrototype, tw } from '@proto.ui/core';
import {
  asDialogClose,
  type DialogCloseProps,
  type DialogCloseExposes,
} from '@proto.ui/prototypes-base/dialog';
import { COMMAND_BLOCKED, COMMAND_FOCUS } from '../interactive-surface';
import { FLAT_COMMAND, FLAT_FILL, FLAT_FILL_PRESSED } from '../overlay-surface';
import { TYPE_HEADLINE } from '../type-scale';

export type LiquidGlassDialogCloseProps = DialogCloseProps & {
  prominence?: 'regular' | 'prominent' | 'destructive';
};

export default definePrototype<LiquidGlassDialogCloseProps, DialogCloseExposes>({
  name: 'liquid-glass-dialog-close',
  setup(def) {
    const behavior = asDialogClose();
    def.props.define({
      prominence: {
        type: 'enum',
        empty: 'fallback',
        options: ['regular', 'prominent', 'destructive'],
      },
    });
    def.props.setDefaults({ prominence: 'regular' });

    def.feedback.style.use(tw(FLAT_COMMAND, TYPE_HEADLINE));
    def.feedback.style.use(tw(FLAT_FILL));
    def.rule({
      when: (w) => w.prop('prominence').eq('prominent'),
      intent: (i) => i.feedback.style.use(tw('bg-primary text-primary-foreground')),
    });
    def.rule({
      when: (w) => w.prop('prominence').eq('destructive'),
      intent: (i) => i.feedback.style.use(tw('text-destructive')),
    });

    const state = behavior.getState!;
    def.rule({
      when: (w) =>
        w.all(
          w.not(w.prop('prominence').eq('prominent')),
          w.state(state('pressed')!).eq(true),
          w.state(state('disabled')!).eq(false)
        ),
      intent: (i) => i.feedback.style.use(tw(FLAT_FILL_PRESSED)),
    });
    def.rule({
      when: (w) =>
        w.all(
          w.prop('prominence').eq('prominent'),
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
      intent: (i) => i.feedback.style.use(tw(COMMAND_BLOCKED)),
    });
  },
});
