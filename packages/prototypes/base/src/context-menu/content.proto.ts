import { setupMenuContent } from '../menu-primitives/menu-content';
import { defineMenuPart } from '../menu-primitives/parts';
import { contextMenu } from './command';
import type {
  ContextMenuContentProps,
  ContextMenuContentExposes,
  ContextMenuContentAsHookContract,
  ContextMenuContentHandles,
} from './types';

const content = defineMenuPart<
  ContextMenuContentProps,
  ContextMenuContentExposes,
  ContextMenuContentAsHookContract,
  ContextMenuContentHandles
>(
  'as-context-menu-content',
  'base-context-menu-content',
  (def) => setupMenuContent(def, contextMenu),
  'panel'
);
export const asContextMenuContent = content.hook;
export default content.prototype;
