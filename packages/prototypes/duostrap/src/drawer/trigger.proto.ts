import { definePrototype } from '@proto.ui/core/authoring';
import { asDrawerTrigger } from '@proto.ui/prototypes-base/drawer/trigger/proto';
import { setupButtonVisual04 } from '../button/visual-authoring';

const drawerTrigger = definePrototype({
  name: 'duostrap-drawer-trigger',
  setup(def) {
    const state = asDrawerTrigger();
    setupButtonVisual04(def, state);
    return (r) => r.el('div', {}, [r.slot()]);
  },
});

export default drawerTrigger;
