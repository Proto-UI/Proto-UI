import type { ActionMenu } from '../menu-primitives/action-menu';
import {
  DROPDOWN_CONTEXT,
  DROPDOWN_FAMILY,
  DROPDOWN_SUB_CONTEXT,
  createDropdownContentId,
} from './authoring';

export const dropdownMenu: ActionMenu = {
  family: DROPDOWN_FAMILY,
  context: DROPDOWN_CONTEXT,
  sub: DROPDOWN_SUB_CONTEXT,
  opensAt: 'trigger',
  openMethod: 'openDropdown',
  rootIdPrefix: 'pui-dropdown-',
  contentId: createDropdownContentId,
};
