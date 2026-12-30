import { definePrototype, tw, type Prototype } from '@proto.ui/core/authoring';
import {
  asContextMenuTrigger,
  type ContextMenuTriggerProps,
  type ContextMenuTriggerExposes,
} from '@proto.ui/prototypes-base/context-menu';
import { useMenuFocusPaint } from '../dropdown/menu-paint';

export default definePrototype({
  name: 'duostrap-context-menu-trigger',
  setup(def) {
    const behavior = asContextMenuTrigger();
    def.rule({
      when: () => true,
      style: tw(
        'block min-w-0 text-[14px] font-normal leading-[20px] text-foreground outline-none select-none'
      ),
    });
    useMenuFocusPaint(behavior.stateHandles!);
    return (r) => r.el('div', {}, [r.slot()]);
  },
}) as Prototype<ContextMenuTriggerProps, ContextMenuTriggerExposes>;
