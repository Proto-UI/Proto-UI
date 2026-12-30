import { contentPart } from '../menu-primitives/menu-content';
import { contextMenu } from './command';
import type {
  ContextMenuContentProps,
  ContextMenuContentExposes,
  ContextMenuContentAsHookContract,
  ContextMenuContentHandles,
} from './types';

const content = contentPart<
  ContextMenuContentProps,
  ContextMenuContentExposes,
  ContextMenuContentAsHookContract,
  ContextMenuContentHandles
>('context-menu', contextMenu);
export const asContextMenuContent = content.hook;
export default content.prototype;
