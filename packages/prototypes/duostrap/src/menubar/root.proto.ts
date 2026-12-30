import { definePrototype, tw, type Prototype } from '@proto.ui/core/authoring';
import {
  asMenubarRoot,
  type MenubarRootProps,
  type MenubarRootExposes,
} from '@proto.ui/prototypes-base/menubar';

export default definePrototype({
  name: 'duostrap-menubar-root',
  setup(def) {
    asMenubarRoot();
    const scheme = def.meta.preference('preference.colorScheme');
    def.rule({
      when: () => true,
      style: tw(
        'relative inline-flex min-w-0 flex-wrap items-center gap-[2px] min-h-[40px] px-[8px] py-[4px] rounded-[4px] border font-sans shadow-xs'
      ),
    });
    def.rule({
      when: (read) => read.get(scheme) !== 'dark',
      style: tw(
        'border-border bg-[#f5f5f5_linear-gradient(#fff,#e6e6e6)_0_0_repeat-x] text-[#333]'
      ),
    });
    def.rule({
      when: (read) => read.get(scheme) === 'dark',
      style: tw('border-border bg-secondary text-secondary-foreground'),
    });
    return (r) => r.el('div', {}, [r.slot()]);
  },
}) as Prototype<MenubarRootProps, MenubarRootExposes>;
