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
  rootSurface: {
    resolution: { kind: 'host' },
    layout: {
      kind: 'explicit',
      targets: {
        react: 'block',
        vue3: 'block',
        vue2: 'block',
        'web-components': 'block',
        gpui: 'box',
        flutter: 'box',
      },
    },
  },
  name: 'base-command-empty',
  setup() {
    asCommandEmpty();
    return (r) => r.slot();
  },
});
