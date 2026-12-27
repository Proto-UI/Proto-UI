import { definePrototype } from '@proto.ui/core/authoring';
import { asButton } from '@proto.ui/prototypes-base/button/proto';
import { setupShadcnButtonPaint } from './paint04';

const button = definePrototype({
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
  name: 'shadcn-button',
  setup(def) {
    // Base remains the only activation/focus/disabled/press owner.
    setupShadcnButtonPaint(def, asButton());
    return (r) => r.slot();
  },
});

export default button;
