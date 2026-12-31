import type { ActionMenu } from '../menu-primitives/action-menu';
import {
  DROPDOWN_CONTEXT,
  DROPDOWN_EXTENSIONS,
  DROPDOWN_FAMILY,
  DROPDOWN_ITEM_CONTEXT,
  createDropdownContentId,
} from './shared';

export const dropdownMenu: ActionMenu = {
  family: DROPDOWN_FAMILY,
  context: DROPDOWN_CONTEXT,
  item: DROPDOWN_ITEM_CONTEXT,
  sub: DROPDOWN_EXTENSIONS.subContext,
  opensAt: 'trigger',
  openMethod: 'openDropdown',
  rootIdPrefix: 'pui-dropdown-',
  contentId: createDropdownContentId,
};
