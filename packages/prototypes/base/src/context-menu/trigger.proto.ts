import { defineAsHook, definePrototype } from '@proto.ui/core/authoring';
import type { AsHookCaller, Prototype } from '@proto.ui/core';
import { setupContextMenuTrigger } from './command';
import type {
  ContextMenuTriggerProps,
  ContextMenuTriggerExposes,
  ContextMenuTriggerAsHookContract,
} from './types';

export const asContextMenuTrigger = defineAsHook({
  name: 'as-context-menu-trigger',
  setup: (def) => setupContextMenuTrigger(def),
}) as unknown as AsHookCaller<
  ContextMenuTriggerProps,
  ContextMenuTriggerExposes,
  ContextMenuTriggerAsHookContract
>;

const contextMenuTrigger = definePrototype({
  name: 'base-context-menu-trigger',
  setup() {
    asContextMenuTrigger();
    return (r) => r.el('div', {}, [r.slot()]);
  },
}) as Prototype<ContextMenuTriggerProps, ContextMenuTriggerExposes>;

export default contextMenuTrigger;
