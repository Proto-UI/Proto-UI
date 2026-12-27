import { definePrototype } from '@proto.ui/core/authoring';
import { asDrawerTitle } from '@proto.ui/prototypes-base/drawer/title/proto';
import { setupShadcnProfilePaint04 } from '../style-scope/authoring';
import { DRAWER_TITLE } from './visual-authoring';

const drawerTitle = definePrototype({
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
  name: 'shadcn-drawer-title',
  setup(def) {
    asDrawerTitle();
    setupShadcnProfilePaint04(def, DRAWER_TITLE, 'new-york-v4');
    return (r) => r.slot();
  },
});

export default drawerTitle;
