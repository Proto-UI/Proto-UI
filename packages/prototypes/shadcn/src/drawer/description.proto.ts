import { definePrototype } from '@proto.ui/core/authoring';
import { asDrawerDescription } from '@proto.ui/prototypes-base/drawer/description/proto';
import { setupShadcnProfilePaint04 } from '../style-scope/authoring';
import { DRAWER_DESCRIPTION } from './visual-authoring';

const drawerDescription = definePrototype({
  name: 'shadcn-drawer-description',
  setup(def) {
    asDrawerDescription();
    setupShadcnProfilePaint04(def, DRAWER_DESCRIPTION, 'new-york-v4');
    return (r) => r.el('div', {}, [r.slot()]);
  },
});

export default drawerDescription;
