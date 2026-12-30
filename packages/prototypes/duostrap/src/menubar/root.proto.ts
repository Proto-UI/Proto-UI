import { definePrototype, tw, type Prototype } from '@proto.ui/core/authoring';
import {
  asMenubarRoot,
  type MenubarRootProps,
  type MenubarRootExposes,
} from '@proto.ui/prototypes-base/menubar';
import { useMenubarPalette } from './paint';

export default definePrototype({
  name: 'duostrap-menubar-root',
  setup(def) {
    asMenubarRoot();
    def.rule({
      when: () => true,
      style: tw(
        'relative inline-flex min-w-0 flex-wrap items-center gap-[2px] min-h-[40px] px-[8px] py-[4px] rounded-[4px] border font-sans shadow-xs'
      ),
    });
    useMenubarPalette();
    return (r) => r.el('div', {}, [r.slot()]);
  },
}) as Prototype<MenubarRootProps, MenubarRootExposes>;
