import { definePrototype } from '@proto.ui/core';
import {
  asDropdownItem,
  type DropdownItemProps as BaseDropdownItemProps,
  type DropdownItemExposes,
} from '@proto.ui/prototypes-base/dropdown';
import { setupMenuRow } from '../menu-row';

export interface DropdownItemProps extends BaseDropdownItemProps {
  inset?: boolean;
  variant?: 'default' | 'destructive';
}

export default definePrototype<DropdownItemProps, DropdownItemExposes>({
  name: 'liquid-glass-dropdown-item',
  modules: asDropdownItem.modules,
  setup(def) {
    const behavior = asDropdownItem();
    const state = (name: 'disabled' | 'focused' | 'focusVisible' | 'hovered' | 'pressed') =>
      behavior.getState!(name)!;
    setupMenuRow(
      def,
      {
        disabled: state('disabled'),
        focused: state('focused'),
        focusVisible: state('focusVisible'),
        hovered: state('hovered'),
        pressed: state('pressed'),
      },
      false
    );
    return behavior.render;
  },
});
