import { definePrototype, tw, type Prototype } from '@proto.ui/core/authoring';
import {
  asDropdownContent,
  type DropdownContentProps,
  type DropdownContentExposes,
} from '@proto.ui/prototypes-base/dropdown';
import { useMenuPlacement } from './menu-paint';

export default definePrototype({
  name: 'duostrap-dropdown-content',
  setup(def) {
    const behavior = asDropdownContent();
    behavior.asTransition.configure({ enterDuration: 0, leaveDuration: 0 });
    useMenuPlacement({ align: 'start', sideOffset: 2 });
    def.rule({
      when: () => true,
      style: tw(
        'z-[1000] min-w-[160px] max-w-[var(--proto-ui-available-width)] max-h-[var(--proto-ui-available-height)] overflow-y-auto rounded-[6px] border border-[rgb(0_0_0/20%)] bg-background bg-clip-padding text-foreground py-[5px] shadow-[0_5px_10px_rgb(0_0_0/20%)]'
      ),
    });
    return (r) => r.el('div', {}, [r.slot()]);
  },
}) as Prototype<DropdownContentProps, DropdownContentExposes>;
