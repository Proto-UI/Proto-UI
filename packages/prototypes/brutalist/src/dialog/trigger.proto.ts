import { definePrototype, tw } from '@proto.ui/core/authoring';
import { asDialogTrigger } from '@proto.ui/prototypes-base/dialog/authoring';
import {
  BRUTALIST_HOVER_LIFT_TOKENS,
  BRUTALIST_MOTION_HIT_TOKENS,
  BRUTALIST_PRESS_TOKENS,
} from '../style';
import { setupDialogCommandPaint } from './command-paint';

// P-BRUTALIST-DIALOG-TRIGGER-ENTRY
const dialogTrigger = definePrototype({
  name: 'brutalist-dialog-trigger',
  setup(def) {
    // P-BRUTALIST-DIALOG-TRIGGER-BASE-INHERITANCE
    const command = asDialogTrigger();
    // P-BRUTALIST-DIALOG-TRIGGER-VISUAL-GRAMMAR + P-BRUTALIST-DIALOG-TRIGGER-PAIR-INVARIANT
    def.rule({
      when: () => true,
      style: tw(
        'group/brutalist-dialog-trigger inline-flex shrink-0 items-center justify-center rounded-base border-2 border-black bg-sky text-sky-foreground font-sans font-medium text-sm whitespace-nowrap outline-none select-none h-10 gap-2 px-4 shadow-[4px_4px_0_0_#000]'
      ),
    });
    // P-BRUTALIST-DIALOG-TRIGGER-INTERACTION
    setupDialogCommandPaint(
      def,
      command,
      tw(BRUTALIST_HOVER_LIFT_TOKENS, BRUTALIST_MOTION_HIT_TOKENS),
      tw(BRUTALIST_PRESS_TOKENS, BRUTALIST_MOTION_HIT_TOKENS)
    );
    return (r) => r.el('div', {}, [r.slot()]);
  },
});

export default dialogTrigger;
