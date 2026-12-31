import { setupMenuRoot } from '../menu-primitives/action-menu';
import { defineMenuPart } from '../menu-primitives/parts';
import { contextMenu } from './command';
import type {
  ContextMenuRootProps,
  ContextMenuRootExposes,
  ContextMenuRootAsHookContract,
} from './types';

const root = defineMenuPart<ContextMenuRootProps, ContextMenuRootExposes, ContextMenuRootAsHookContract>(
  'as-context-menu-root',
  'base-context-menu-root',
  (def) => setupMenuRoot(def, contextMenu)
);
export const asContextMenuRoot = root.hook;
export default root.prototype;
