import { definePrototype, tw, type Prototype } from '@proto.ui/core/authoring';
import {
  asNavigationMenuTrigger,
  type NavigationMenuTriggerProps,
  type NavigationMenuTriggerExposes,
} from '@proto.ui/prototypes-base/navigation-menu';
import { useNavigationTriggerPaint } from './interaction-paint';

export default definePrototype({
  name: 'duostrap-navigation-menu-trigger',
  setup(def) {
    const behavior = asNavigationMenuTrigger();
    def.rule({
      when: () => true,
      style: tw(
        'inline-flex min-w-0 items-center justify-center gap-[6px] rounded-[5px] mr-[2px] my-[2px] px-[12px] py-[8px] text-[14px] font-normal leading-[14px] text-[#08c] cursor-pointer select-none outline-none'
      ),
    });
    useNavigationTriggerPaint(behavior);
    return (r) => r.el('div', {}, [r.slot()]);
  },
}) as unknown as Prototype<NavigationMenuTriggerProps, NavigationMenuTriggerExposes>;
