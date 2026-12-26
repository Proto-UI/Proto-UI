import { definePrototype } from '@proto.ui/core/authoring';
import { asDrawerTrigger } from '@proto.ui/prototypes-base/drawer/trigger/proto';
import { setupGlassTrigger } from '../popover/command-paint';

const drawerTrigger = definePrototype({
  name: 'liquid-glass-drawer-trigger',
  setup(def) {
    const props = def.props.define({
      variant: {
        type: 'enum',
        options: ['regular', 'prominent'],
        default: 'regular',
        empty: 'fallback',
      },
    });
    setupGlassTrigger(def, asDrawerTrigger(), props.variant);
    return (r) => r.el('div', {}, [r.slot()]);
  },
});

export default drawerTrigger;
