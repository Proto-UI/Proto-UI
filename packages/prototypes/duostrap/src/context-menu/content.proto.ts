import { definePrototype, tw, type Prototype } from '@proto.ui/core/authoring';
import {
  asContextMenuContent,
  type ContextMenuContentProps,
  type ContextMenuContentExposes,
} from '@proto.ui/prototypes-base/context-menu';

export default definePrototype({
  name: 'duostrap-context-menu-content',
  setup(def) {
    const behavior = asContextMenuContent();
    behavior.asTransition.configure({ enterDuration: 0, leaveDuration: 0 });
    def.rule({
      when: () => true,
      style: tw(
        'z-[1000] min-w-[160px] max-w-[var(--proto-ui-available-width)] max-h-[var(--proto-ui-available-height)] overflow-y-auto rounded-[6px] border border-[rgb(0_0_0/20%)] bg-background bg-clip-padding text-foreground py-[5px] shadow-[0_5px_10px_rgb(0_0_0/20%)] outline-none'
      ),
    });
    return (r) => r.el('div', {}, [r.slot()]);
  },
}) as Prototype<ContextMenuContentProps, ContextMenuContentExposes>;
