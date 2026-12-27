import { definePrototype } from '@proto.ui/core/authoring';
import { asDrawerTrigger } from '@proto.ui/prototypes-base/drawer/trigger/proto';
import { setupGlassTrigger } from '../popover/command-paint';

const drawerTrigger = definePrototype({
  rootSurface: {
    resolution: { kind: 'host' },
    layout: {
      kind: 'explicit',
      targets: {
        react: 'inline-flex',
        vue3: 'inline-flex',
        vue2: 'inline-flex',
        'web-components': 'inline-flex',
        gpui: 'row',
        flutter: 'row',
      },
    },
  },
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
    return (r) => r.slot();
  },
});

export default drawerTrigger;
