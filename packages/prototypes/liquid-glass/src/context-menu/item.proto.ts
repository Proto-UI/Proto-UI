import { definePrototype, type Prototype } from '@proto.ui/core/authoring';
import {
  asContextMenuItem,
  type ContextMenuItemProps as BaseContextMenuItemProps,
  type ContextMenuItemExposes,
} from '@proto.ui/prototypes-base/context-menu';
import { useMenuRow } from '../dropdown/menu-paint';

export type ContextMenuItemProps = BaseContextMenuItemProps & {
  inset?: boolean;
  variant?: 'default' | 'destructive';
};

const item = definePrototype({
  name: 'liquid-glass-context-menu-item',
  setup() {
    useMenuRow(asContextMenuItem().stateHandles!);
    return (r) => r.el('div', {}, [r.slot()]);
  },
});

export default item as Prototype<ContextMenuItemProps, ContextMenuItemExposes>;
