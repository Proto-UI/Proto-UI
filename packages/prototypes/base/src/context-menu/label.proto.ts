import { defineAsHook, definePrototype } from '@proto.ui/core/authoring';
import type { AsHookCaller, Prototype } from '@proto.ui/core';
import { setupMenuLabel } from '../menu-primitives/selection-items-setup';
import type {
  MenuLabelAsHookContract,
  MenuLabelExposes,
  MenuLabelProps,
} from '../menu-primitives/extensions-types';
import { contextMenuRows } from './command';

export const asContextMenuLabel = defineAsHook({
  name: 'as-context-menu-label',
  setup: (def) => setupMenuLabel(def, contextMenuRows),
}) as unknown as AsHookCaller<MenuLabelProps, MenuLabelExposes, MenuLabelAsHookContract>;

const contextMenuLabel = definePrototype({
  name: 'base-context-menu-label',
  setup() {
    asContextMenuLabel();
    return (r) => r.el('div', {}, [r.slot()]);
  },
}) as Prototype<MenuLabelProps, MenuLabelExposes>;

export default contextMenuLabel;
