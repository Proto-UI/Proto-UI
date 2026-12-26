import { defineAsHook, definePrototype } from '@proto.ui/core/authoring';
import { setupEmpty } from '../search-primitives/authoring';
import { COMMAND_CONTEXT, COMMAND_FAMILY } from '../search-primitives/identities';

export const asCommandEmpty = defineAsHook({
  name: 'as-command-empty',
  setup(def) {
    return setupEmpty(def, COMMAND_FAMILY, COMMAND_CONTEXT);
  },
});

export default definePrototype({
  name: 'base-command-empty',
  setup() {
    asCommandEmpty();
    return (r) => r.el('div', {}, [r.slot()]);
  },
});
