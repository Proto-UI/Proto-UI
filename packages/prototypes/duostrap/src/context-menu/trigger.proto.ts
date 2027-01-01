import { definePrototype, tw } from '@proto.ui/core/authoring';
import { asContextMenuTrigger } from '@proto.ui/prototypes-base/context-menu/trigger/proto';

export default definePrototype({
  name: 'duostrap-context-menu-trigger',
  setup(def) {
    const { disabled, focusVisible } = asContextMenuTrigger();
    def.rule({
      when: () => true,
      style: tw(
        'block min-w-0 text-[14px] font-normal leading-[20px] text-foreground outline-none select-none'
      ),
    });
    def.rule({ when: (read) => read.get(disabled), style: tw('text-[#999] cursor-default') });
    def.rule({ when: (read) => read.get(focusVisible), style: tw('ring-2 ring-inset ring-ring') });
    return (r) => r.el('div', {}, [r.slot()]);
  },
});
