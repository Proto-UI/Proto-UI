import type {
  MessageScrollerRootProps,
  MessageScrollerRootExposes,
  MessageScrollerViewportExposes,
} from '@proto.ui/prototypes-base/message-scroller';
import { definePrototype, tw } from '@proto.ui/core';
import {
  asMessageScrollerRoot,
  asMessageScrollerViewport,
} from '@proto.ui/prototypes-base/message-scroller';
import {
  setupShadcnStyleScope,
  setupShadcnStyleSelection,
  type ShadcnStyleProps,
} from '../style-scope';
export type * from '@proto.ui/prototypes-base/message-scroller';
export type ShadcnMessageScrollerRootProps = MessageScrollerRootProps & ShadcnStyleProps;
export type ShadcnMessageScrollerViewportProps = ShadcnStyleProps;

// shadcn-ui/ui@3d98900e: bases/base/ui/message-scroller.tsx and the
// independently retained new-york-v4/ui/message-scroller.tsx. The Base
// protocol owns while-at-end follow and the currently bounded three parts.
export const messageScrollerRoot = definePrototype<
  ShadcnMessageScrollerRootProps,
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
        gpui: 'box',
        flutter: 'box',
      },
    },
  },
  name: 'shadcn-message-scroller-root',
  modules: asMessageScrollerRoot.modules,
  setup(def) {
    const inherited = asMessageScrollerRoot();
    setupShadcnStyleScope(def);
    def.feedback.style.use(
      tw('relative flex h-full w-full min-h-0 min-w-0 flex-col overflow-hidden')
    );
    return inherited.render;
  },
});
export { messageScrollerRoot as shadcnMessageScrollerRoot };

export const messageScrollerViewport = definePrototype<
  ShadcnMessageScrollerViewportProps,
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
  name: 'shadcn-message-scroller-viewport',
  modules: asMessageScrollerViewport.modules,
  setup(def) {
    const inherited = asMessageScrollerViewport();
    const style = setupShadcnStyleSelection(def, 'new-york-v4');
    const state = inherited.getAsHookHandle?.('as-scroll-area-viewport')?.stateHandles;
    if (!state)
      throw new Error('[shadcn-message-scroller] Required viewport focus state is unavailable.');
    // The inherited Scroll Surface alone owns while-at-end follow, requests,
    // reader interruption and system/composed negotiation. Paint cannot
    // convert an ordinary system scroller into clipped, non-scrollable content.
    def.feedback.style.use(
      tw('h-full w-full min-h-0 min-w-0 overflow-y-auto overscroll-contain outline-none')
    );
    def.rule({
      when: (w) => w.all(w.state(state.focusVisible).eq(true), w.state(style).eq('lyra')),
      intent: (i) =>
        i.feedback.style.use(tw('ring-1 ring-ring/50 ring-inset forced-colors-focus-outline')),
    });
    def.rule({
      when: (w) =>
        w.all(
          w.state(state.focusVisible).eq(true),
          w.any(w.state(style).eq('mira'), w.state(style).eq('sera'))
        ),
      intent: (i) =>
        i.feedback.style.use(tw('ring-2 ring-ring/30 ring-inset forced-colors-focus-outline')),
    });
    def.rule({
      when: (w) =>
        w.all(
          w.state(state.focusVisible).eq(true),
          w.any(w.state(style).eq('luma'), w.state(style).eq('rhea'))
        ),
      intent: (i) =>
        i.feedback.style.use(tw('ring-3 ring-ring/30 ring-inset forced-colors-focus-outline')),
    });
    def.rule({
      when: (w) =>
        w.all(
          w.state(state.focusVisible).eq(true),
          w.any(
            w.state(style).eq('vega'),
            w.state(style).eq('nova'),
            w.state(style).eq('maia'),
            w.state(style).eq('new-york-v4')
          )
        ),
      intent: (i) =>
        i.feedback.style.use(tw('ring-2 ring-ring ring-inset forced-colors-focus-outline')),
    });
    return inherited.render;
  },
});
export { messageScrollerViewport as shadcnMessageScrollerViewport };
