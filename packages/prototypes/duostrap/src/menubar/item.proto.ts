import { definePrototype, tw } from '@proto.ui/core/authoring';
import {
  asMenubarItem,
  type MenubarItemProps as BaseMenubarItemProps,
} from '@proto.ui/prototypes-base/menubar';
import { menubarItemPalette, setupMenuItemInset, useMenuItemPaint } from '../dropdown/menu-paint';

export type MenubarItemProps = BaseMenubarItemProps & {
  inset?: boolean;
  variant?: 'default' | 'destructive';
};

export default definePrototype({
  name: 'duostrap-menubar-item',
  setup(def) {
    const state = asMenubarItem().stateHandles;
    if (state === undefined) throw new Error('Missing Base menu item state');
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
      palette: menubarItemPalette,
    });
    return (r) => r.el('div', {}, [r.slot()]);
  },
});
