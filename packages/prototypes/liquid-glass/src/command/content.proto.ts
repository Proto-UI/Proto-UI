import { definePrototype, tw } from '@proto.ui/core';
import {
  asCommandContent,
  type CommandContentProps,
  type CommandContentExposes,
} from '@proto.ui/prototypes-base/command';

export type { CommandContentProps };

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
  name: 'liquid-glass-command-content',
  modules: asCommandContent.modules,
  setup(def) {
    const behavior = asCommandContent();
    // The command list is ordinary content-layer paint; a containing dialog owns glass.
    def.feedback.style.use(
      tw(
        'min-h-0 min-w-0 w-full max-h-80 overflow-x-hidden overflow-y-auto rounded-2xl border border-border bg-secondary p-1 text-secondary-foreground shadow-md'
      )
    );
    def.rule({
      when: (w) => w.meta('preference.reducedTransparency').eq('reduce'),
      intent: (i) => i.feedback.style.use(tw('shadow-none')),
    });
    return behavior.render;
  },
});
