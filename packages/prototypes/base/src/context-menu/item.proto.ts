import { defineAsHook, definePrototype } from '@proto.ui/core/authoring';
import type { AsHookCaller, Prototype } from '@proto.ui/core';
import { setupMenuItem } from '../menu-primitives/action-menu';
import { contextMenu } from './command';
import type {
  ContextMenuItemProps,
  ContextMenuItemExposes,
  ContextMenuItemAsHookContract,
} from './types';

export const asContextMenuItem = defineAsHook({
  name: 'as-context-menu-item',
  setup: (def) => setupMenuItem(def, contextMenu),
}) as unknown as AsHookCaller<
  ContextMenuItemProps,
  ContextMenuItemExposes,
  ContextMenuItemAsHookContract
>;

const contextMenuItem = definePrototype({
  name: 'base-context-menu-item',
  setup() {
    asContextMenuItem();
    return (r) => r.el('div', {}, [r.slot()]);
  },
}) as Prototype<ContextMenuItemProps, ContextMenuItemExposes>;

export default contextMenuItem;
