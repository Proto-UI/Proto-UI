import { defineAsHook, definePrototype } from '@proto.ui/core/authoring';
import type { AsHookCaller, Prototype } from '@proto.ui/core';
import { setupMenuRoot } from '../menu-primitives/action-menu';
import { contextMenu } from './command';
import type {
  ContextMenuRootProps,
  ContextMenuRootExposes,
  ContextMenuRootAsHookContract,
} from './types';

export const asContextMenuRoot = defineAsHook({
  name: 'as-context-menu-root',
  setup: (def) => setupMenuRoot(def, contextMenu),
}) as unknown as AsHookCaller<
  ContextMenuRootProps,
  ContextMenuRootExposes,
  ContextMenuRootAsHookContract
>;

const contextMenuRoot = definePrototype({
  name: 'base-context-menu-root',
  setup() {
    asContextMenuRoot();
    return (r) => r.el('div', {}, [r.slot()]);
  },
}) as Prototype<ContextMenuRootProps, ContextMenuRootExposes>;

export default contextMenuRoot;
