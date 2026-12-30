import { definePrototype, tw, type Prototype } from '@proto.ui/core/authoring';
import {
  asMenubarContent,
  type MenubarContentProps,
  type MenubarContentExposes,
} from '@proto.ui/prototypes-base/menubar';
import { useMenuPlacement } from '../dropdown/menu-paint';

export default definePrototype({
  name: 'duostrap-menubar-content',
  setup(def) {
    asMenubarContent();
    useMenuPlacement({ sideOffset: 2 });
    def.rule({
      when: () => true,
      style: tw(
        'z-[1000] min-w-[160px] max-w-[var(--proto-ui-available-width)] max-h-[var(--proto-ui-available-height)] overflow-y-auto rounded-[6px] border border-border bg-background bg-clip-padding text-foreground py-[5px] font-sans outline-none shadow-[0_5px_10px_rgb(0_0_0/20%)]'
      ),
    });
    return (r) => r.el('div', {}, [r.slot()]);
  },
}) as unknown as Prototype<MenubarContentProps, MenubarContentExposes>;
