import type { ActionMenu } from '../menu-primitives/action-menu';
import {
  actionMenuParent,
  type MenuExtensionsEnv,
} from '../menu-primitives/extensions-item-helpers';
import {
  DROPDOWN_CONTEXT,
  DROPDOWN_FAMILY,
  DROPDOWN_GROUP_FAMILY,
  DROPDOWN_RADIO_GROUP_CONTEXT,
  DROPDOWN_RADIO_GROUP_FAMILY,
  DROPDOWN_SUB_CONTEXT,
  DROPDOWN_SUB_FAMILY,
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

/** What the submenus, checkbox rows and radio rows of the menu share. */
export const dropdownRows: MenuExtensionsEnv = {
  subIdPrefix: 'pui-dropdown-sub-',
  family: DROPDOWN_FAMILY,
  parent: (def) => actionMenuParent(def, DROPDOWN_CONTEXT),
  groupFamily: DROPDOWN_GROUP_FAMILY,
  radioFamily: DROPDOWN_RADIO_GROUP_FAMILY,
  radioContext: DROPDOWN_RADIO_GROUP_CONTEXT,
  subFamily: DROPDOWN_SUB_FAMILY,
  subContext: DROPDOWN_SUB_CONTEXT,
  counted: true,
  focusableWhenDisabled: true,
  arrowsInParent: false,
};
