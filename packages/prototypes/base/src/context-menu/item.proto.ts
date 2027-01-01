import { defineAsHook, definePrototype, type AsHook } from '@proto.ui/core/authoring';
import type { Prototype } from '@proto.ui/core';
import { setupMenuItem } from '../menu-primitives/action-menu';
import { contextMenu } from './command';
import type { ContextMenuItemProps, ContextMenuItemExposes } from './types';

export const asContextMenuItem: AsHook<ReturnType<typeof setupMenuItem>> = defineAsHook({
  name: 'as-context-menu-item',
  setup: (def) => setupMenuItem(def, contextMenu),
});

const contextMenuItem = definePrototype({
  name: 'base-context-menu-item',
  setup() {
    asContextMenuItem();
    return (r) => r.el('div', {}, [r.slot()]);
  },
}) as Prototype<ContextMenuItemProps, ContextMenuItemExposes>;

export default contextMenuItem;
