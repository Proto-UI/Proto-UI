import { defineAsHook, definePrototype, type AsHook } from '@proto.ui/core/authoring';
import { setupSeparator } from '../search-primitives/authoring';
import { COMMAND_FAMILY } from '../search-primitives/identities';

export const asCommandSeparator: AsHook<void> = defineAsHook({
  name: 'as-command-separator',
  setup(def) {
    setupSeparator(def, COMMAND_FAMILY);
  },
  projectHandle() {
    return { render: () => null } as unknown as void;
  },
});

export default definePrototype({
  name: 'base-command-separator',
  setup() {
    asCommandSeparator();
    return () => null;
  },
});
