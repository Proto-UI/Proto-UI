import { definePrototype, type Prototype, tw } from '@proto.ui/core/authoring';
import {
  asMenubarTrigger,
  type MenubarTriggerProps,
  type MenubarTriggerExposes,
} from '@proto.ui/prototypes-base/menubar';
import { useMenuTriggerPaint } from '../dropdown/menu-paint';
import { TYPE_BODY } from '../type-scale';

const menubarTrigger = definePrototype({
  name: 'liquid-glass-menubar-trigger',
  setup(def) {
    const { disabled, expanded, focused, focusVisible } = asMenubarTrigger().stateHandles!;
    def.rule({
      when: () => true,
      style: tw(
        'inline-flex box-border min-w-0 cursor-pointer select-none items-center justify-center rounded-full px-4 py-[7px] font-sans font-normal text-secondary-foreground outline-none',
        TYPE_BODY
      ),
    });
    useMenuTriggerPaint({
      disabled,
      focusVisible,
      disabledStyle: 'text-disabled-foreground',
      active: { focused, expanded },
    });
    return (r) => r.el('div', {}, [r.slot()]);
  },
});

export default menubarTrigger as unknown as Prototype<MenubarTriggerProps, MenubarTriggerExposes>;
