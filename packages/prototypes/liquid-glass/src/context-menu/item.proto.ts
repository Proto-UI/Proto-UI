import { definePrototype, type Prototype } from '@proto.ui/core/authoring';
import { asContextMenuItem } from '@proto.ui/prototypes-base/context-menu/item/proto';
import type {
  ContextMenuItemProps as BaseProps,
  ContextMenuItemExposes,
} from '@proto.ui/prototypes-base/context-menu';
import { setupLiquidGlassMenuRow } from '../menu-paint04';

export type ContextMenuItemProps = BaseProps & {
  inset?: boolean;
  variant?: 'default' | 'destructive';
};

const contextMenuItem = definePrototype({
  name: 'liquid-glass-context-menu-item',
  setup(def) {
    const row = asContextMenuItem();
    setupLiquidGlassMenuRow(def, row, (_read) => false);
    return (r) => r.el('div', {}, [r.slot()]);
  },
});

export default contextMenuItem as Prototype<ContextMenuItemProps, ContextMenuItemExposes>;
