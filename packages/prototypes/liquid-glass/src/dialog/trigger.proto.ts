import { definePrototype } from '@proto.ui/core/authoring';
import { asDialogTrigger } from '@proto.ui/prototypes-base/dialog/authoring';
import { setupGlassTrigger } from '../popover/command-paint';

const dialogTrigger = definePrototype({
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
  name: 'liquid-glass-dialog-trigger',
  setup(def) {
    const props = def.props.define({
      prominence: {
        type: 'enum',
        options: ['regular', 'prominent'],
        default: 'regular',
        empty: 'fallback',
      },
    });
    setupGlassTrigger(def, asDialogTrigger(), props.prominence);
    return (r) => r.slot();
  },
});

export default dialogTrigger;
