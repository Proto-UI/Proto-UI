import { definePrototype } from '@proto.ui/core/authoring';
import { asDrawerTitle } from '@proto.ui/prototypes-base/drawer/title/proto';
import { setupShadcnProfilePaint04 } from '../style-scope/authoring';
import { DRAWER_TITLE } from './visual-authoring';

const drawerTitle = definePrototype({
  name: 'shadcn-drawer-title',
  setup(def) {
    asDrawerTitle();
    setupShadcnProfilePaint04(def, DRAWER_TITLE, 'new-york-v4');
    return (r) => r.el('div', {}, [r.slot()]);
  },
});

export default drawerTitle;
