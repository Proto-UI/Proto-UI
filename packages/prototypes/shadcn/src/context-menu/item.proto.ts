import { definePrototype, type Prototype } from '@proto.ui/core/authoring';
import { asContextMenuItem } from '@proto.ui/prototypes-base/context-menu/item/proto';
import { paintMenuItem04 } from '../dropdown/menu-item-authoring';
import type { ContextMenuItemExposes, ContextMenuItemProps } from './types';

const item = definePrototype({
  name: 'shadcn-context-menu-item',
  setup(def) {
    const { active, disabled, focused, focusVisible, pressed } = asContextMenuItem();
    paintMenuItem04(def, 'context-menu', active, disabled, focused, focusVisible, pressed);
    return (r) => r.el('div', {}, [r.slot()]);
  },
}) as Prototype<ContextMenuItemProps, ContextMenuItemExposes>;

/** P-SHADCN-CONTEXT-MENU-ITEM-DIRECT-ENTRY; Base owns selection, keyboard navigation and exposed state. */
export default item;
