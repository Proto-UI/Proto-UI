import { defineAsHook, definePrototype } from '@proto.ui/core/authoring';
import type { AsHookCaller, Prototype } from '@proto.ui/core';
import { setupMenuSeparator } from '../menu-primitives/selection-items-setup';
import type {
  MenuSeparatorAsHookContract,
  MenuSeparatorExposes,
  MenuSeparatorProps,
} from '../menu-primitives/extensions-types';
import { contextMenuRows } from './command';

export const asContextMenuSeparator = defineAsHook({
  name: 'as-context-menu-separator',
  setup: (def) => setupMenuSeparator(def, contextMenuRows),
}) as unknown as AsHookCaller<
  MenuSeparatorProps,
  MenuSeparatorExposes,
  MenuSeparatorAsHookContract
>;

const contextMenuSeparator = definePrototype({
  name: 'base-context-menu-separator',
  setup() {
    asContextMenuSeparator();
    return (r) => r.el('div', {}, []);
  },
}) as Prototype<MenuSeparatorProps, MenuSeparatorExposes>;

export default contextMenuSeparator;
