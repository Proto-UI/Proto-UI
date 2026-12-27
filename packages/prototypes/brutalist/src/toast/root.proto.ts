import { definePrototype, tw, type RunHandle } from '@proto.ui/core';
import {
  asToastRoot,
  TOAST_VIEWPORT_CONTEXT,
  type ToastRootProps as BaseToastRootProps,
  type ToastRootExposes,
  type ToastType,
} from '@proto.ui/prototypes-base/toast';

export type BrutalistToastType = ToastType;
export type ToastRootProps = BaseToastRootProps;

export default definePrototype<ToastRootProps, ToastRootExposes>({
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
  name: 'brutalist-toast-root',
  setup(def) {
    const behavior = asToastRoot();
    const state = behavior.stateHandles!;
    const transitionState = behavior.getAsHookHandle!('asTransition')!.transitionState;
    def.props.setDefaults({ hideOverflow: false });

    const swipeAxis = def.state.enum('toastSwipeAxis', 'x', { options: ['x', 'y'] as const });
    const syncAxis = (run: RunHandle<ToastRootProps>) => {
      const dir = run.context.tryRead(TOAST_VIEWPORT_CONTEXT)?.swipeDirection ?? 'right';
      swipeAxis.set(dir === 'up' || dir === 'down' ? 'y' : 'x', 'reason: observe Toast swipe axis');
    };
    def.context.trySubscribe(TOAST_VIEWPORT_CONTEXT, syncAxis);
    def.lifecycle.onCreated(syncAxis);
    def.lifecycle.onMounted(syncAxis);

    // Passive grouping surface per design-contract.mdx: 5px rounded-base,
    // 2px border, DM Sans medium body, and static 3px foreground hard shadow.
    def.feedback.style.use(
      tw(
        'absolute left-0 right-0 w-full rounded-base border-2 border-foreground shadow-[3px_3px_0_0_var(--pui-foreground)] font-sans font-medium grid gap-2 min-w-0 max-w-full p-4 text-start transition-[transform,opacity,height,visibility] duration-200 ease-out'
      )
    );
    def.rule({
      when: (w) =>
        w.any(w.meta('preference.reducedMotion').eq('reduce'), w.state(state.swiping).eq(true)),
      intent: (i) => i.feedback.style.use(tw('transition-none')),
    });
    def.rule({
      when: (w) => w.state(state.type).eq('default'),
      intent: (i) => i.feedback.style.use(tw('bg-background text-foreground')),
    });
    def.rule({
      when: (w) => w.state(state.type).eq('success'),
      intent: (i) => i.feedback.style.use(tw('bg-mint text-mint-foreground')),
    });
    def.rule({
      when: (w) => w.state(state.type).eq('info'),
      intent: (i) => i.feedback.style.use(tw('bg-sky text-sky-foreground')),
    });
    def.rule({
      when: (w) => w.state(state.type).eq('warning'),
      intent: (i) => i.feedback.style.use(tw('bg-canary text-canary-foreground')),
    });
    def.rule({
      when: (w) => w.state(state.type).eq('error'),
      intent: (i) => i.feedback.style.use(tw('bg-coral text-coral-foreground')),
    });
    def.rule({
      when: (w) => w.state(state.type).eq('loading'),
      intent: (i) => i.feedback.style.use(tw('bg-lavender text-lavender-foreground')),
    });

    def.rule({
      when: (w) =>
        w.any(
          w.state(state.position).eq('bottom-left'),
          w.state(state.position).eq('bottom-center'),
          w.state(state.position).eq('bottom-right')
        ),
      intent: (i) => i.feedback.style.use(tw('bottom-0 origin-top')),
    });
    def.rule({
      when: (w) =>
        w.any(
          w.state(state.position).eq('top-left'),
          w.state(state.position).eq('top-center'),
          w.state(state.position).eq('top-right')
        ),
      intent: (i) => i.feedback.style.use(tw('top-0 origin-bottom')),
    });
    def.rule({
      when: (w) => w.state(swipeAxis).eq('x'),
      intent: (i) => i.feedback.style.use(tw('translate-x-[calc(var(--pui-swipe-offset)*1px)]')),
    });
    def.rule({
      when: (w) => w.state(state.open).eq(true),
      intent: (i) =>
        i.feedback.style.use(
          tw(
            'pointer-events-auto visible order-[var(--pui-stack-index)] z-[calc(1000_-_var(--pui-stack-index))]'
          )
        ),
    });
    def.rule({
      when: (w) =>
        w.all(
          w.state(state.open).eq(true),
          w.state(transitionState).eq('entering'),
          w.not(w.meta('preference.reducedMotion').eq('reduce'))
        ),
      intent: (i) => i.feedback.style.use(tw('animate-in fade-in-0 duration-200')),
    });
    def.rule({
      when: (w) =>
        w.all(
          w.state(state.open).eq(true),
          w.not(w.state(state.stackIndex).gte(1)),
          w.state(swipeAxis).eq('x')
        ),
      intent: (i) => i.feedback.style.use(tw('translate-y-0 scale-[1] opacity-100')),
    });
    def.rule({
      when: (w) =>
        w.all(
          w.state(state.open).eq(true),
          w.not(w.state(state.stackIndex).gte(1)),
          w.state(swipeAxis).eq('y')
        ),
      intent: (i) =>
        i.feedback.style.use(
          tw('translate-y-[calc(var(--pui-swipe-offset)*1px)] scale-[1] opacity-100')
        ),
    });
    def.rule({
      when: (w) =>
        w.all(
          w.state(state.open).eq(true),
          w.state(state.expanded).eq(false),
          w.state(state.stackIndex).gte(1)
        ),
      intent: (i) =>
        i.feedback.style.use(tw('scale-[calc(1_-_var(--pui-stack-index)*0.04)] opacity-100')),
    });
    def.rule({
      when: (w) =>
        w.all(
          w.state(state.open).eq(true),
          w.state(state.expanded).eq(false),
          w.state(state.stackIndex).gte(1),
          w.state(state.frontHeight).gte(1)
        ),
      intent: (i) =>
        i.feedback.style.use(tw('h-[calc(var(--pui-front-height)*1px)] overflow-hidden')),
    });
    def.rule({
      when: (w) =>
        w.all(
          w.state(state.open).eq(true),
          w.state(state.expanded).eq(false),
          w.state(state.stackIndex).gte(1),
          w.state(swipeAxis).eq('x'),
          w.any(
            w.state(state.position).eq('bottom-left'),
            w.state(state.position).eq('bottom-center'),
            w.state(state.position).eq('bottom-right')
          )
        ),
      intent: (i) => i.feedback.style.use(tw('translate-y-[calc(var(--pui-stack-index)*-12px)]')),
    });
    def.rule({
      when: (w) =>
        w.all(
          w.state(state.open).eq(true),
          w.state(state.expanded).eq(false),
          w.state(state.stackIndex).gte(1),
          w.state(swipeAxis).eq('y'),
          w.any(
            w.state(state.position).eq('bottom-left'),
            w.state(state.position).eq('bottom-center'),
            w.state(state.position).eq('bottom-right')
          )
        ),
      intent: (i) =>
        i.feedback.style.use(
          tw('translate-y-[calc(var(--pui-stack-index)*-12px_+_var(--pui-swipe-offset)*1px)]')
        ),
    });
    def.rule({
      when: (w) =>
        w.all(
          w.state(state.open).eq(true),
          w.state(state.expanded).eq(false),
          w.state(state.stackIndex).gte(1),
          w.state(swipeAxis).eq('x'),
          w.any(
            w.state(state.position).eq('top-left'),
            w.state(state.position).eq('top-center'),
            w.state(state.position).eq('top-right')
          )
        ),
      intent: (i) => i.feedback.style.use(tw('translate-y-[calc(var(--pui-stack-index)*12px)]')),
    });
    def.rule({
      when: (w) =>
        w.all(
          w.state(state.open).eq(true),
          w.state(state.expanded).eq(false),
          w.state(state.stackIndex).gte(1),
          w.state(swipeAxis).eq('y'),
          w.any(
            w.state(state.position).eq('top-left'),
            w.state(state.position).eq('top-center'),
            w.state(state.position).eq('top-right')
          )
        ),
      intent: (i) =>
        i.feedback.style.use(
          tw('translate-y-[calc(var(--pui-stack-index)*12px_+_var(--pui-swipe-offset)*1px)]')
        ),
    });
    def.rule({
      when: (w) =>
        w.all(
          w.state(state.open).eq(true),
          w.state(state.expanded).eq(true),
          w.state(state.stackIndex).gte(1)
        ),
      intent: (i) => i.feedback.style.use(tw('scale-[1] opacity-100')),
    });
    def.rule({
      when: (w) =>
        w.all(
          w.state(state.open).eq(true),
          w.state(state.expanded).eq(true),
          w.state(state.stackIndex).gte(1),
          w.state(swipeAxis).eq('x'),
          w.any(
            w.state(state.position).eq('bottom-left'),
            w.state(state.position).eq('bottom-center'),
            w.state(state.position).eq('bottom-right')
          )
        ),
      intent: (i) => i.feedback.style.use(tw('translate-y-[calc(var(--pui-stack-offset)*-1px)]')),
    });
    def.rule({
      when: (w) =>
        w.all(
          w.state(state.open).eq(true),
          w.state(state.expanded).eq(true),
          w.state(state.stackIndex).gte(1),
          w.state(swipeAxis).eq('y'),
          w.any(
            w.state(state.position).eq('bottom-left'),
            w.state(state.position).eq('bottom-center'),
            w.state(state.position).eq('bottom-right')
          )
        ),
      intent: (i) =>
        i.feedback.style.use(
          tw('translate-y-[calc(var(--pui-stack-offset)*-1px_+_var(--pui-swipe-offset)*1px)]')
        ),
    });
    def.rule({
      when: (w) =>
        w.all(
          w.state(state.open).eq(true),
          w.state(state.expanded).eq(true),
          w.state(state.stackIndex).gte(1),
          w.state(swipeAxis).eq('x'),
          w.any(
            w.state(state.position).eq('top-left'),
            w.state(state.position).eq('top-center'),
            w.state(state.position).eq('top-right')
          )
        ),
      intent: (i) => i.feedback.style.use(tw('translate-y-[calc(var(--pui-stack-offset)*1px)]')),
    });
    def.rule({
      when: (w) =>
        w.all(
          w.state(state.open).eq(true),
          w.state(state.expanded).eq(true),
          w.state(state.stackIndex).gte(1),
          w.state(swipeAxis).eq('y'),
          w.any(
            w.state(state.position).eq('top-left'),
            w.state(state.position).eq('top-center'),
            w.state(state.position).eq('top-right')
          )
        ),
      intent: (i) =>
        i.feedback.style.use(
          tw('translate-y-[calc(var(--pui-stack-offset)*1px_+_var(--pui-swipe-offset)*1px)]')
        ),
    });
    def.rule({
      when: (w) => w.all(w.state(state.open).eq(true), w.state(state.limited).eq(true)),
      intent: (i) => i.feedback.style.use(tw('pointer-events-none opacity-0 invisible')),
    });
    def.rule({
      when: (w) => w.state(state.open).eq(false),
      intent: (i) => i.feedback.style.use(tw('z-0 pointer-events-none')),
    });
    def.rule({
      when: (w) => w.all(w.state(state.open).eq(false), w.state(transitionState).eq('leaving')),
      intent: (i) => i.feedback.style.use(tw('opacity-0 scale-[0.95]')),
    });

    return behavior.render;
  },
});
