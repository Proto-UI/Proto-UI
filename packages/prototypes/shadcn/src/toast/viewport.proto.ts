import { definePrototype, tw } from '@proto.ui/core';
import { asToastViewport, type ToastViewportExposes } from '@proto.ui/prototypes-base/toast';
import type { ToastViewportProps } from './types';
import { setupShadcnStyleScope } from '../style-scope';

const VIEWPORT_PLACEMENTS = [
  ['top-left', tw('top-6 left-6')],
  ['top-center', tw('top-6 left-1/2 -translate-x-1/2')],
  ['top-right', tw('top-6 right-6')],
  ['bottom-left', tw('bottom-6 left-6')],
  ['bottom-center', tw('bottom-6 left-1/2 -translate-x-1/2')],
  ['bottom-right', tw('bottom-6 right-6')],
] as const;

export default definePrototype<ToastViewportProps, ToastViewportExposes>({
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
  name: 'shadcn-toast-viewport',
  setup(def) {
    const behavior = asToastViewport();
    const state = behavior.stateHandles!;
    setupShadcnStyleScope(def);
    def.feedback.style.use(
      tw(
        'fixed z-50 block w-[356px] max-w-[calc(100vw_-_2rem)] transition-[height] duration-350 ease-[cubic-bezier(0.22,1,0.36,1)]'
      )
    );
    def.rule({
      when: (w) => w.meta('preference.reducedMotion').eq('reduce'),
      intent: (i) => i.feedback.style.use(tw('transition-none')),
    });
    // While collapsed or empty, keep the viewport click-through so only open
    // cards receive pointer hits. Once expanded with open messages, switch the
    // viewport itself to pointer-events-auto so the full stackHeight box
    // (including inter-card gaps) stays inside the hover region without jitter.
    def.rule({
      when: (w) => w.state(state.hasOpen).eq(false),
      intent: (i) => i.feedback.style.use(tw('h-0')),
    });
    def.rule({
      when: (w) => w.any(w.state(state.hasOpen).eq(false), w.state(state.expanded).eq(false)),
      intent: (i) => i.feedback.style.use(tw('pointer-events-none')),
    });
    def.rule({
      when: (w) => w.all(w.state(state.hasOpen).eq(true), w.state(state.expanded).eq(true)),
      intent: (i) => i.feedback.style.use(tw('pointer-events-auto')),
    });
    def.rule({
      when: (w) => w.all(w.state(state.hasOpen).eq(true), w.state(state.stackHeight).gte(1)),
      intent: (i) => i.feedback.style.use(tw('h-[calc(var(--pui-stack-height)*1px)]')),
    });
    for (const [position, placement] of VIEWPORT_PLACEMENTS) {
      def.rule({
        when: (w) => w.state(state.position).eq(position),
        intent: (i) => i.feedback.style.use(placement),
      });
    }
    return behavior.render;
  },
});
