import { defineAsHook, type AsHook, definePrototype } from '@proto.ui/core/authoring';
import type { Prototype } from '@proto.ui/core';
import { setupMenuRoot } from '../menu-primitives/action-menu';
import { contextMenu } from './command';
import type { ContextMenuRootProps, ContextMenuRootExposes } from './types';

export const asContextMenuRoot: AsHook<ReturnType<typeof setupMenuRoot>> = defineAsHook({
  name: 'as-context-menu-root',
  setup: (def) => setupMenuRoot(def, contextMenu),
});

const contextMenuRoot = definePrototype({
  name: 'base-context-menu-root',
  setup() {
    asContextMenuRoot();
    return (r) => r.el('div', {}, [r.slot()]);
  },
}) as Prototype<ContextMenuRootProps, ContextMenuRootExposes>;

export default contextMenuRoot;
