import { setupMenuRoot } from '../menu-primitives/action-menu';
import { menuPart } from '../menu-primitives/parts';
import { contextMenu } from './command';
import type {
  ContextMenuRootProps,
  ContextMenuRootExposes,
  ContextMenuRootAsHookContract,
} from './types';

const root = menuPart<ContextMenuRootProps, ContextMenuRootExposes, ContextMenuRootAsHookContract>(
  'context-menu-root',
  (def) => setupMenuRoot(def, contextMenu)
);
export const asContextMenuRoot = root.hook;
export default root.prototype;
