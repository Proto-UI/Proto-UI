import { definePrototype, type Prototype } from '@proto.ui/core/authoring';
import { asDropdownItem } from '@proto.ui/prototypes-base/dropdown/item/proto';
import type {
  DropdownItemProps as BaseProps,
  DropdownItemExposes,
} from '@proto.ui/prototypes-base/dropdown';
import { setupLiquidGlassMenuRow } from '../menu-paint04';

export type DropdownItemProps = BaseProps & {
  inset?: boolean;
  variant?: 'default' | 'destructive';
};

const dropdownItem = definePrototype({
  name: 'liquid-glass-dropdown-item',
  setup(def) {
    const row = asDropdownItem();
    setupLiquidGlassMenuRow(def, row, (_read) => false);
    return (r) => r.el('div', {}, [r.slot()]);
  },
});

export default dropdownItem as Prototype<DropdownItemProps, DropdownItemExposes>;
