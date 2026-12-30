import { menuContext, type ActionMenu } from '../menu-primitives/action-menu';
import {
  DROPDOWN_CONTEXT,
  DROPDOWN_FAMILY,
  DROPDOWN_EXTENSIONS,
  DROPDOWN_AUTHORING_CONTEXT,
  DROPDOWN_ITEM_CONTEXT,
  DROPDOWN_ITEM_AUTHORING_CONTEXT,
  createDropdownContentId,
  createDropdownRootId,
} from './shared';

export const dropdownMenu: ActionMenu = {
  family: DROPDOWN_FAMILY,
  context: menuContext(DROPDOWN_CONTEXT, (facts) => facts),
  trigger: DROPDOWN_AUTHORING_CONTEXT,
  items: [DROPDOWN_ITEM_CONTEXT, DROPDOWN_ITEM_AUTHORING_CONTEXT],
  sub: DROPDOWN_EXTENSIONS.subContext,
  rootId: createDropdownRootId,
  contentId: createDropdownContentId,
};
