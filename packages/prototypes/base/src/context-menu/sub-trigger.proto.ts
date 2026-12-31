import { defineAsHook, definePrototype } from '@proto.ui/core/authoring';
import type { AsHookCaller, Prototype } from '@proto.ui/core';
import { setupMenuSubTrigger } from '../menu-primitives/submenu-setup';
import type {
  MenuSubTriggerAsHookContract,
  MenuSubTriggerExposes,
  MenuSubTriggerProps,
} from '../menu-primitives/extensions-types';
import { contextMenuRows } from './command';

export const asContextMenuSubTrigger = defineAsHook({
  name: 'as-context-menu-sub-trigger',
  setup: (def) => setupMenuSubTrigger(def, contextMenuRows),
}) as unknown as AsHookCaller<
  MenuSubTriggerProps,
  MenuSubTriggerExposes,
  MenuSubTriggerAsHookContract
>;

const contextMenuSubTrigger = definePrototype({
  name: 'base-context-menu-sub-trigger',
  setup() {
    asContextMenuSubTrigger();
    return (r) => r.el('div', {}, [r.slot()]);
  },
}) as Prototype<MenuSubTriggerProps, MenuSubTriggerExposes>;

export default contextMenuSubTrigger;
