import { definePrototype, tw } from '@proto.ui/core';
import {
  asDrawerTrigger,
  type DrawerTriggerProps,
  type DrawerTriggerExposes,
} from '@proto.ui/prototypes-base/drawer';

export default definePrototype<DrawerTriggerProps, DrawerTriggerExposes>({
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
  name: 'brutalist-drawer-trigger',
  setup(def) {
    const behavior = asDrawerTrigger();
    // The admitted density-only slice keeps these commands flat; generic
    // Button elevation and expanded hit regions are outside this boundary.
    def.feedback.style.use(
      tw(
        'inline-flex items-center justify-center rounded-base border-2 border-foreground bg-background min-h-10 px-4 py-2 text-sm font-medium min-w-0 max-w-full whitespace-normal wrap-anywhere text-center outline-none'
      )
    );
    const state = behavior.getState!;
    def.rule({
      when: (w) => w.state(state('focusVisible')!).eq(true),
      intent: (i) => i.feedback.style.use(tw('ring-2 ring-ring ring-offset-2')),
    });
    def.rule({
      when: (w) => w.state(state('disabled')!).eq(true),
      intent: (i) => i.feedback.style.use(tw('opacity-50 cursor-not-allowed')),
    });
    return behavior.render;
  },
});
