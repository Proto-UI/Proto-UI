import type {
  MessageScrollerRootProps,
  MessageScrollerRootExposes,
  MessageScrollerViewportProps,
  MessageScrollerViewportExposes,
} from '@proto.ui/prototypes-base/message-scroller';
import { definePrototype, tw } from '@proto.ui/core';
import {
  asMessageScrollerRoot,
  asMessageScrollerViewport,
} from '@proto.ui/prototypes-base/message-scroller';
export type * from '@proto.ui/prototypes-base/message-scroller';

export const messageScrollerRoot = definePrototype<
  MessageScrollerRootProps,
  MessageScrollerRootExposes
>({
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
  name: 'brutalist-message-scroller-root',
  modules: asMessageScrollerRoot.modules,
  setup(def) {
    const behavior = asMessageScrollerRoot();
    def.feedback.style.use(
      tw(
        'relative flex h-full w-full min-h-0 min-w-0 max-w-full flex-col overflow-hidden rounded-base border-2 border-black bg-secondary-background text-foreground shadow-[4px_4px_0_0_#000] font-sans font-medium'
      )
    );
    return behavior.render;
  },
});
export { messageScrollerRoot as brutalistMessageScrollerRoot };

export const messageScrollerViewport = definePrototype<
  MessageScrollerViewportProps,
  MessageScrollerViewportExposes
>({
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
  name: 'brutalist-message-scroller-viewport',
  modules: asMessageScrollerViewport.modules,
  setup(def) {
    const behavior = asMessageScrollerViewport();
    def.feedback.style.use(
      tw(
        'relative h-full w-full min-h-0 min-w-0 max-w-full overflow-y-auto overscroll-contain rounded-none text-foreground font-sans font-medium outline-none'
      )
    );
    const states = behavior.getAsHookHandle?.('as-scroll-area-viewport')?.stateHandles;
    if (!states)
      throw new Error('[brutalist-message-scroller] Required viewport focus state is unavailable.');
    def.rule({
      when: (w) => w.state(states.focusVisible).eq(true),
      intent: (i) =>
        i.feedback.style.use(
          tw('outline-none ring-2 ring-ring ring-inset forced-colors-focus-outline')
        ),
    });
    return behavior.render;
  },
});
export { messageScrollerViewport as brutalistMessageScrollerViewport };
