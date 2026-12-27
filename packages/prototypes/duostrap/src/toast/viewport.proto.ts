import { definePrototype, tw } from '@proto.ui/core';
import {
  asToastViewport,
  type ToastViewportProps,
  type ToastViewportExposes,
} from '@proto.ui/prototypes-base/toast';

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
  name: 'duostrap-toast-viewport',
  modules: asToastViewport.modules,
  setup(def) {
    const behavior = asToastViewport();
    const state = behavior.stateHandles!;
    def.props.setDefaults({ gap: 10 });
    // Existing viewport geometry is a Proto extension. Bootstrap alerts do
    // not define a fixed toast stack, keyboard hotkey or focus-first owner.
    def.feedback.style.use(
      tw(
        'fixed z-50 block w-[368px] max-w-[calc(100vw_-_2rem)] transition-[height] duration-200 ease-out'
      )
    );
    def.rule({
      when: (w) => w.meta('preference.reducedMotion').eq('reduce'),
      intent: (i) => i.feedback.style.use(tw('transition-none')),
    });
    for (const [position, placement] of VIEWPORT_PLACEMENTS) {
      def.rule({
        when: (w) => w.state(state.position).eq(position),
        intent: (i) => i.feedback.style.use(placement),
      });
    }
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
    return behavior.render;
  },
});
