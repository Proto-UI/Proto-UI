import { definePrototype } from '@proto.ui/core/authoring';
import { asPopoverTrigger } from '@proto.ui/prototypes-base/popover/trigger/proto';
import { setupPopoverCommandPaint } from './command-paint';

export default definePrototype({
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
  name: 'duostrap-popover-trigger',
  setup(def) {
    setupPopoverCommandPaint(def, asPopoverTrigger());
    return (r) => r.slot();
  },
});
