import type { OverlayTiming } from '../behaviors/overlay-presence';
import {
  defineAsHook,
  type AsHook,
  type Definition,
  definePrototype,
  tw,
} from '@proto.ui/core/authoring';
import type { Prototype } from '@proto.ui/core';
import { setupMenuContent } from '../menu-primitives/menu-content';
import { contextMenu } from './command';
import type { ContextMenuContentProps, ContextMenuContentExposes } from './types';

/** A skin chooses the timing of the panel's existing presence, without another transition. */
export function setupContextMenuContent(def: Definition, timing: OverlayTiming) {
  return setupMenuContent(def, contextMenu, timing);
}

export const asContextMenuContent: AsHook<ReturnType<typeof setupMenuContent>> = defineAsHook({
  name: 'as-context-menu-content',
  setup: (def) => setupMenuContent(def, contextMenu),
});

const contextMenuContent = definePrototype({
  name: 'base-context-menu-content',
  setup() {
    asContextMenuContent();
    return (r) => r.el('div', { style: tw('absolute z-40') }, [r.slot()]);
  },
}) as Prototype<ContextMenuContentProps, ContextMenuContentExposes>;

export default contextMenuContent;
