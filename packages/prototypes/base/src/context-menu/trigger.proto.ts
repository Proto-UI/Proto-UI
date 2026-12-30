import { menuPart } from '../menu-primitives/parts';
import { setupContextMenuTrigger } from './command';
import type {
  ContextMenuTriggerProps,
  ContextMenuTriggerExposes,
  ContextMenuTriggerAsHookContract,
} from './types';

const trigger = menuPart<
  ContextMenuTriggerProps,
  ContextMenuTriggerExposes,
  ContextMenuTriggerAsHookContract
>('context-menu-trigger', setupContextMenuTrigger);
export const asContextMenuTrigger = trigger.hook;
export default trigger.prototype;
