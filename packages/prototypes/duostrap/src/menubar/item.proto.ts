import { definePrototype, tw, type Prototype } from '@proto.ui/core/authoring';
import {
  asMenubarItem,
  type MenubarItemProps as BaseMenubarItemProps,
  type MenubarItemExposes,
} from '@proto.ui/prototypes-base/menubar';
import { setupMenuItemInset, useMenuItemPaint } from '../dropdown/menu-paint';

export type MenubarItemProps = BaseMenubarItemProps & {
  inset?: boolean;
  variant?: 'default' | 'destructive';
};

export default definePrototype({
  name: 'duostrap-menubar-item',
  setup(def) {
    const state = asMenubarItem().stateHandles;
    if (!state) throw new Error('Missing Base menu item state');
    def.rule({
      when: () => true,
      style: tw(
        'flex min-w-0 items-center gap-[8px] pr-[20px] py-[3px] text-[14px] font-normal leading-[20px] text-foreground whitespace-nowrap cursor-pointer select-none outline-none'
      ),
    });
    setupMenuItemInset(def, tw('pl-[32px]'));
    useMenuItemPaint({
      disabled: state.disabled,
      focused: state.focused,
      focusVisible: state.focusVisible,
      destructive: tw(
        'bg-[#da4f49_linear-gradient(#ee5f5b,#bd362f)_0_0_repeat-x] text-primary-foreground'
      ),
      disabledStyle: tw('text-muted-foreground cursor-default pointer-events-none'),
      focusStyle: tw('ring-2 ring-inset ring-ring'),
    });
    return (r) => r.el('div', {}, [r.slot()]);
  },
}) as Prototype<MenubarItemProps, MenubarItemExposes>;
