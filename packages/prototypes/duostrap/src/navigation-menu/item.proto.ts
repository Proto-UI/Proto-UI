import { definePrototype, tw } from '@proto.ui/core/authoring';
import { asNavigationMenuItem } from '@proto.ui/prototypes-base/navigation-menu';
import { useNavigationEntryPaint } from './interaction-paint';

export default definePrototype({
  name: 'duostrap-navigation-menu-item',
  setup(def) {
    const behavior = asNavigationMenuItem();
    def.rule({
      when: () => true,
      style: tw(
        'block min-w-0 px-[20px] py-[3px] text-[14px] font-normal leading-[20px] text-foreground whitespace-nowrap cursor-pointer select-none outline-none'
      ),
    });
    useNavigationEntryPaint({ owner: def, behavior, link: false });
    return (r) => r.el('div', {}, [r.slot()]);
  },
});
