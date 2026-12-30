import { definePrototype, tw } from '@proto.ui/core/authoring';
import { useMenubarTriggerPaint } from './paint';

export default definePrototype({
  name: 'duostrap-menubar-trigger',
  setup(def) {
    useMenubarTriggerPaint();
    def.rule({
      when: () => true,
      style: tw(
        'inline-flex min-w-0 items-center justify-center rounded-[4px] px-[12px] py-[7px] text-[14px] font-normal leading-[18px] cursor-pointer select-none outline-none'
      ),
    });
    return (r) => r.el('div', {}, [r.slot()]);
  },
});
