import { definePrototype, tw, type Prototype } from '@proto.ui/core/authoring';
import {
  asMenubarTrigger,
  type MenubarTriggerProps,
  type MenubarTriggerExposes,
} from '@proto.ui/prototypes-base/menubar';
import { useMenubarTriggerPaint } from './trigger-paint';

export default definePrototype({
  name: 'duostrap-menubar-trigger',
  setup(def) {
    const behavior = asMenubarTrigger();
    def.rule({
      when: () => true,
      style: tw(
        'inline-flex min-w-0 items-center justify-center rounded-[4px] px-[12px] py-[7px] text-[14px] font-normal leading-[18px] cursor-pointer select-none outline-none'
      ),
    });
    useMenubarTriggerPaint(behavior);
    return (r) => r.el('div', {}, [r.slot()]);
  },
}) as unknown as Prototype<MenubarTriggerProps, MenubarTriggerExposes>;
