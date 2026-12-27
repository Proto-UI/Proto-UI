import { definePrototype } from '@proto.ui/core/authoring';
import { asDropdownGroup } from '@proto.ui/prototypes-base/dropdown/group/proto';

const dropdownGroup = definePrototype({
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
  name: 'duostrap-dropdown-group',
  setup() {
    // A semantic grouping owner; historical menus add no group chrome.
    asDropdownGroup();
    return (r) => r.slot();
  },
});

export default dropdownGroup;
