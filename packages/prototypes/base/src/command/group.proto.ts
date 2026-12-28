import { defineAsHook, definePrototype } from '@proto.ui/core/authoring';
import { setupGroup, projectGroup } from '../search-primitives/authoring';
import {
  COMMAND_FAMILY,
  COMMAND_GROUP_FAMILY,
  COMMAND_CONTEXT,
} from '../search-primitives/identities';

export const asCommandGroup = defineAsHook({
  name: 'as-command-group',
  setup(def) {
    return setupGroup(def, COMMAND_FAMILY, COMMAND_GROUP_FAMILY, COMMAND_CONTEXT);
  },
  projectHandle: projectGroup,
});

export default definePrototype({
  name: 'base-command-group',
  setup() {
    asCommandGroup();
    return (r) => r.el('div', {}, [r.slot()]);
  },
});
