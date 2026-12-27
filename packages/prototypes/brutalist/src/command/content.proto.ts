import { definePrototype, tw } from '@proto.ui/core';
import {
  asCommandContent,
  type CommandContentProps,
  type CommandContentExposes,
} from '@proto.ui/prototypes-base/command';
export default definePrototype<CommandContentProps, CommandContentExposes>({
  rootSurface: {
    resolution: { kind: 'host' },
    layout: {
      kind: 'explicit',
      targets: {
        react: 'flex',
        vue3: 'flex',
        vue2: 'flex',
        'web-components': 'flex',
        gpui: 'row',
        flutter: 'row',
      },
    },
  },
  name: 'brutalist-command-content',
  modules: asCommandContent.modules,
  setup(def) {
    const behavior = asCommandContent();
    def.feedback.style.use(
      tw(
        'flex flex-col gap-0.5 min-h-0 min-w-0 w-full max-h-[18.75rem] scroll-py-1.5 overflow-x-hidden overflow-y-auto p-1.5'
      )
    );
    return behavior.render;
  },
});
