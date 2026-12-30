import { setupMenuItem } from '../menu-primitives/action-menu';
import { menuPart } from '../menu-primitives/parts';
import { contextMenu } from './command';
import type {
  ContextMenuItemProps,
  ContextMenuItemExposes,
  ContextMenuItemAsHookContract,
} from './types';

const item = menuPart<ContextMenuItemProps, ContextMenuItemExposes, ContextMenuItemAsHookContract>(
  'context-menu-item',
  (def) => setupMenuItem(def, contextMenu)
);
export const asContextMenuItem = item.hook;
export default item.prototype;
