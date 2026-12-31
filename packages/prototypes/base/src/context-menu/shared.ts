import { createMenuExtensions } from '../menu-primitives/extensions';
import { closeMenu } from '../menu-primitives/rows';
import { CONTEXT_MENU_CONTEXT, CONTEXT_MENU_FAMILY, CONTEXT_MENU_SUB_CONTEXT } from './authoring';

export { createContextMenuContentId, CONTEXT_MENU_CONTEXT, CONTEXT_MENU_FAMILY } from './authoring';

export type { ContextMenuFocusReason, ContextMenuOpenRequest } from './types';

export const CONTEXT_MENU_EXTENSIONS = createMenuExtensions({
  slug: 'context-menu',
  family: CONTEXT_MENU_FAMILY,
  parentContext: CONTEXT_MENU_CONTEXT,
  subContext: CONTEXT_MENU_SUB_CONTEXT,
  isParentOpen: (ctx) => ctx.open,
  isParentDisabled: (ctx) => ctx.disabled,
  requestParentClose: closeMenu(CONTEXT_MENU_FAMILY),
  useParentCollection: true,
  focusableWhenDisabled: true,
});
