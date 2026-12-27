import { definePrototype, tw } from '@proto.ui/core';
import { asCommandContent, type CommandContentExposes } from '@proto.ui/prototypes-base/command';
import type { CommandContentProps } from './types';
import { setupCommandPartPaint } from './visual';
export default definePrototype<CommandContentProps, CommandContentExposes>({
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
  name: 'shadcn-command-content',
  modules: asCommandContent.modules,
  setup(def) {
    asCommandContent();
    setupCommandPartPaint(def, 'list');
    def.feedback.style.use(tw('min-h-0 min-w-0 w-full overflow-x-hidden overflow-y-auto'));
  },
});
