import { createMenuExtensions } from '../menu-primitives/extensions';
import { closeMenu } from '../menu-primitives/parts';
import type { MenuFocusReason, MenuOpenRequest } from '../menu-primitives/action-menu';
import { DROPDOWN_CONTEXT, DROPDOWN_FAMILY } from './authoring';

export {
  DROPDOWN_CONTEXT,
  DROPDOWN_FAMILY,
  DROPDOWN_GROUP_FAMILY,
  DROPDOWN_ITEM_CONTEXT,
  type DropdownFamily,
  type DropdownGroupFamily,
} from './authoring';

export type DropdownFocusReason = MenuFocusReason;
export type DropdownOpenRequest = MenuOpenRequest;

export function createDropdownContentId(rootId: string): string {
  return (rootId === '' ? 'pui-dropdown' : rootId) + '-content';
}

export const DROPDOWN_EXTENSIONS = createMenuExtensions({
  slug: 'dropdown',
  family: DROPDOWN_FAMILY,
  parentContext: DROPDOWN_CONTEXT,
  isParentOpen: (ctx) => ctx.open,
  isParentDisabled: (ctx) => ctx.disabled,
  requestParentClose: closeMenu(DROPDOWN_FAMILY),
  useParentCollection: true,
  focusableWhenDisabled: true,
});
