import { definePrototype } from '@proto.ui/core/authoring';
import { asPopoverTrigger } from '@proto.ui/prototypes-base/popover/trigger/proto';
import { setupGlassTrigger } from './command-paint';

const popoverTrigger = definePrototype({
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
  name: 'liquid-glass-popover-trigger',
  setup(def) {
    const props = def.props.define({
      prominence: {
        type: 'enum',
        options: ['regular', 'prominent'],
        default: 'regular',
        empty: 'fallback',
      },
    });
    setupGlassTrigger(def, asPopoverTrigger(), props.prominence);
    return (r) => r.slot();
  },
});

export default popoverTrigger;
