import { definePrototype, type Prototype } from '@proto.ui/core/authoring';
import {
  asDropdownItem,
  type DropdownItemProps as BaseDropdownItemProps,
  type DropdownItemExposes,
} from '@proto.ui/prototypes-base/dropdown';
import { useMenuRow } from './menu-paint';

export interface DropdownItemProps extends BaseDropdownItemProps {
  inset?: boolean;
  variant?: 'default' | 'destructive';
}

const item = definePrototype({
  name: 'liquid-glass-dropdown-item',
  setup() {
    useMenuRow(asDropdownItem().stateHandles!);
    return (r) => r.el('div', {}, [r.slot()]);
  },
});

export default item as Prototype<DropdownItemProps, DropdownItemExposes>;
