import { definePrototype, tw } from '@proto.ui/core';
import {
  asTooltipRoot,
  type TooltipRootProps,
  type TooltipRootExposes,
} from '@proto.ui/prototypes-base/tooltip';

export default definePrototype<TooltipRootProps, TooltipRootExposes>({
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
  name: 'liquid-glass-tooltip-root',
  setup(def) {
    const behavior = asTooltipRoot();
    def.feedback.style.use(tw('relative inline-flex min-w-0'));
  },
});
