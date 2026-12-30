import { definePrototype, type Prototype } from '@proto.ui/core/authoring';
import {
  asMenubarItem,
  type MenubarItemProps as BaseMenubarItemProps,
  type MenubarItemExposes,
} from '@proto.ui/prototypes-base/menubar';
import { useMenuRow } from '../dropdown/menu-paint';

export type MenubarItemProps = BaseMenubarItemProps & {
  inset?: boolean;
  variant?: 'default' | 'destructive';
};

const item = definePrototype({
  name: 'liquid-glass-menubar-item',
  setup() {
    useMenuRow(asMenubarItem().stateHandles!);
    return (r) => r.el('div', {}, [r.slot()]);
  },
});

export default item as Prototype<MenubarItemProps, MenubarItemExposes>;
