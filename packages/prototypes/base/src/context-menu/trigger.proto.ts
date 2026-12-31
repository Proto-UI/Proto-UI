import { defineMenuPart } from '../menu-primitives/parts';
import { setupContextMenuTrigger } from './command';
import type {
  ContextMenuTriggerProps,
  ContextMenuTriggerExposes,
  ContextMenuTriggerAsHookContract,
} from './types';

const trigger = defineMenuPart<
  ContextMenuTriggerProps,
  ContextMenuTriggerExposes,
  ContextMenuTriggerAsHookContract
>('as-context-menu-trigger', 'base-context-menu-trigger', setupContextMenuTrigger);
export const asContextMenuTrigger = trigger.hook;
export default trigger.prototype;
