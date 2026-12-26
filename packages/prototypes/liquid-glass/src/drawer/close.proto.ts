import { definePrototype } from '@proto.ui/core/authoring';
import { asDrawerClose } from '@proto.ui/prototypes-base/drawer/close/proto';
import { setupPanelCommand04 } from '../popover/command-paint';

const drawerClose = definePrototype({
  name: 'liquid-glass-drawer-close',
  setup(def) {
    const props = def.props.define({
      variant: {
        type: 'enum',
        options: ['regular', 'prominent'],
        default: 'regular',
        empty: 'fallback',
      },
    });
    setupPanelCommand04(def, asDrawerClose(), props.variant);
    return (r) => r.el('div', {}, [r.slot()]);
  },
});

export default drawerClose;
