import { defineAsHook, definePrototype, tw } from '@proto.ui/core/authoring';
import type { AsHookCaller, Prototype } from '@proto.ui/core';
import { setupMenuSubContent } from '../menu-primitives/submenu-setup';
import type {
  MenuSubContentAsHookContract,
  MenuSubContentExposes,
  MenuSubContentProps,
} from '../menu-primitives/extensions-types';
import { contextMenuRows } from './command';

export const asContextMenuSubContent = defineAsHook({
  name: 'as-context-menu-sub-content',
  setup: (def) => setupMenuSubContent(def, contextMenuRows),
}) as unknown as AsHookCaller<
  MenuSubContentProps,
  MenuSubContentExposes,
  MenuSubContentAsHookContract
>;

const contextMenuSubContent = definePrototype({
  name: 'base-context-menu-sub-content',
  setup() {
    asContextMenuSubContent();
    return (r) => r.el('div', { style: tw('absolute z-40') }, [r.slot()]);
  },
}) as Prototype<MenuSubContentProps, MenuSubContentExposes>;

export default contextMenuSubContent;
