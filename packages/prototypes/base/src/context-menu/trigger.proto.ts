import { defineAsHook, definePrototype, type AsHook } from '@proto.ui/core/authoring';
import type { Prototype } from '@proto.ui/core';
import { setupContextMenuTrigger } from './command';
import type { ContextMenuTriggerProps, ContextMenuTriggerExposes } from './types';

export const asContextMenuTrigger: AsHook<ReturnType<typeof setupContextMenuTrigger>> =
  defineAsHook({
    name: 'as-context-menu-trigger',
    setup: (def) => setupContextMenuTrigger(def),
  });

const contextMenuTrigger = definePrototype({
  name: 'base-context-menu-trigger',
  setup() {
    asContextMenuTrigger();
    return (r) => r.el('div', {}, [r.slot()]);
  },
}) as Prototype<ContextMenuTriggerProps, ContextMenuTriggerExposes>;

export default contextMenuTrigger;
