import { definePrototype, tw } from '@proto.ui/core/authoring';
import {
  asDropdownItem,
  type DropdownItemProps as BaseDropdownItemProps,
} from '@proto.ui/prototypes-base/dropdown';
import { dropdownItemPalette, setupMenuItemInset, useMenuItemPaint } from './menu-paint';

export interface DuostrapDropdownItemProps extends BaseDropdownItemProps {
  inset?: boolean;
  variant?: 'default' | 'destructive';
}

export default definePrototype({
  name: 'duostrap-dropdown-item',
  setup(def) {
    const state = asDropdownItem().stateHandles;
    if (state === undefined) throw new Error('Missing Base menu item state');
    def.rule({
      when: () => true,
      style: tw(
        'relative flex min-w-0 w-full items-center gap-[8px] pr-[20px] py-[3px] text-[14px] font-normal leading-[20px] text-foreground whitespace-nowrap text-start cursor-pointer select-none'
      ),
    });
    setupMenuItemInset(def, tw('pl-9'));
    useMenuItemPaint({
      disabled: state.disabled,
      focused: state.focused,
      focusVisible: state.focusVisible,
      active: state.active,
      hovered: state.hovered,
      palette: dropdownItemPalette,
    });
    return (r) => r.el('div', {}, [r.slot()]);
  },
});
