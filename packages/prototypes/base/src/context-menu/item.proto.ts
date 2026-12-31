import { setupMenuItem } from '../menu-primitives/action-menu';
import { defineMenuPart } from '../menu-primitives/parts';
import { contextMenu } from './command';
import type {
  ContextMenuItemProps,
  ContextMenuItemExposes,
  ContextMenuItemAsHookContract,
} from './types';

const item = defineMenuPart<
  ContextMenuItemProps,
  ContextMenuItemExposes,
  ContextMenuItemAsHookContract
>('as-context-menu-item', 'base-context-menu-item', (def) => setupMenuItem(def, contextMenu));
export const asContextMenuItem = item.hook;
export default item.prototype;
