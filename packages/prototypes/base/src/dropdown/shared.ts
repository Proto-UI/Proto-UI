import { createMenuExtensions } from '../menu-primitives/extensions';
import { closeMenu } from '../menu-primitives/rows';
import { DROPDOWN_CONTEXT, DROPDOWN_FAMILY, DROPDOWN_SUB_CONTEXT } from './authoring';

export {
  createDropdownContentId,
  DROPDOWN_CONTEXT,
  DROPDOWN_FAMILY,
  DROPDOWN_GROUP_FAMILY,
  DROPDOWN_ITEM_CONTEXT,
  type DropdownFamily,
  type DropdownGroupFamily,
} from './authoring';

export type { DropdownFocusReason, DropdownOpenRequest } from './types';

export const DROPDOWN_EXTENSIONS = createMenuExtensions({
  slug: 'dropdown',
  family: DROPDOWN_FAMILY,
  parentContext: DROPDOWN_CONTEXT,
  subContext: DROPDOWN_SUB_CONTEXT,
  isParentOpen: (ctx) => ctx.open,
  isParentDisabled: (ctx) => ctx.disabled,
  requestParentClose: closeMenu(DROPDOWN_FAMILY),
  useParentCollection: true,
  focusableWhenDisabled: true,
});
