import { definePrototype, tw } from '@proto.ui/core';
import { asDrawerClose, type DrawerCloseExposes } from '@proto.ui/prototypes-base/drawer';
import type { DrawerCloseProps } from './types';
import { COMMAND_BLOCKED, COMMAND_FOCUS } from '../interactive-surface';
import {
  EDGE,
  FILL_DISABLED,
  FILL_FLAT,
  FILL_FLAT_PRESSED,
  FILL_PROMINENT,
  FILL_PROMINENT_STRONG,
  FLAT_COMMAND,
} from '../overlay-surface';

export default definePrototype<DrawerCloseProps, DrawerCloseExposes>({
  name: 'liquid-glass-drawer-close',
  setup(def) {
    const behavior = asDrawerClose();
    def.props.define({
      variant: {
        type: 'enum',
        empty: 'fallback',
        options: ['regular', 'prominent'],
      },
    });
    def.props.setDefaults({ variant: 'regular' });

    def.feedback.style.use(tw(FLAT_COMMAND));
    def.feedback.style.use(tw(FILL_FLAT));
    def.rule({
      when: (w) => w.prop('variant').eq('prominent'),
      intent: (i) => i.feedback.style.use(tw(FILL_PROMINENT)),
    });

    const state = behavior.getState!;
    def.rule({
      when: (w) =>
        w.all(
          w.not(w.prop('variant').eq('prominent')),
          w.state(state('pressed')!).eq(true),
          w.state(state('disabled')!).eq(false)
        ),
      intent: (i) => i.feedback.style.use(tw(FILL_FLAT_PRESSED)),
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
        w.all(w.prop('variant').eq('prominent'), w.meta('preference.contrast').eq('more')),
      intent: (i) => i.feedback.style.use(tw(FILL_PROMINENT_STRONG)),
    });
    def.rule({
      when: (w) => w.state(state('disabled')!).eq(true),
      intent: (i) => i.feedback.style.use(tw(COMMAND_BLOCKED, FILL_DISABLED)),
    });
  },
});
