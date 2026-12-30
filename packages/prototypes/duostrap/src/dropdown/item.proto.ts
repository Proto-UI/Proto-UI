import { definePrototype, tw, type Prototype } from '@proto.ui/core/authoring';
import {
  asDropdownItem,
  type DropdownItemProps as BaseDropdownItemProps,
  type DropdownItemExposes,
} from '@proto.ui/prototypes-base/dropdown';
import { setupMenuItemInset, useMenuItemPaint } from './menu-paint';

export interface DuostrapDropdownItemProps extends BaseDropdownItemProps {
  inset?: boolean;
  variant?: 'default' | 'destructive';
}

export default definePrototype({
  name: 'duostrap-dropdown-item',
  setup(def) {
    const state = asDropdownItem().stateHandles;
    if (!state) throw new Error('Missing Base menu item state');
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
      destructive: tw(
        'bg-[#da4f49_linear-gradient(#ee5f5b,#bd362f)_0_0_repeat-x] text-primary-foreground'
      ),
      disabledStyle: tw('text-[#999] cursor-default'),
      focusStyle: tw('ring-2 ring-ring ring-inset'),
    });
    return (r) => r.el('div', {}, [r.slot()]);
  },
}) as Prototype<DuostrapDropdownItemProps, DropdownItemExposes>;
