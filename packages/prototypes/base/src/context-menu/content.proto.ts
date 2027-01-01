import { defineAsHook, definePrototype, tw } from '@proto.ui/core/authoring';
import type { AsHookCaller, Prototype } from '@proto.ui/core';
import { setupMenuContent } from '../menu-primitives/menu-content';
import { contextMenu } from './command';
import type {
  ContextMenuContentProps,
  ContextMenuContentExposes,
  ContextMenuContentAsHookContract,
  ContextMenuContentHandles,
} from './types';

export const asContextMenuContent = defineAsHook({
  name: 'as-context-menu-content',
  setup: (def) => setupMenuContent(def, contextMenu),
}) as unknown as AsHookCaller<
  ContextMenuContentProps,
  ContextMenuContentExposes,
  ContextMenuContentAsHookContract,
  ContextMenuContentHandles
>;

const contextMenuContent = definePrototype({
  name: 'base-context-menu-content',
  setup() {
    asContextMenuContent();
    return (r) => r.el('div', { style: tw('absolute z-40') }, [r.slot()]);
  },
}) as Prototype<ContextMenuContentProps, ContextMenuContentExposes>;

export default contextMenuContent;
