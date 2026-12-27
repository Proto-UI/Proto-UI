import { definePrototype } from '@proto.ui/core/authoring';
import { asDropdownGroup } from '@proto.ui/prototypes-base/dropdown/group/proto';
import { setupShadcnStyleScope04 } from '../style-scope/authoring';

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
  name: 'shadcn-dropdown-group',
  setup(def) {
    asDropdownGroup();
    setupShadcnStyleScope04(def);
    return (r) => r.slot();
  },
});

export default dropdownGroup;
