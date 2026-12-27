import {
  definePrototype,
  delay,
  tw,
  type DelayTask,
  type RendererHandle,
  type RunHandle,
} from '@proto.ui/core';
import {
  asToastRoot,
  TOAST_VIEWPORT_CONTEXT,
  type ToastRootExposes,
  type ToastType,
} from '@proto.ui/prototypes-base/toast';
import type { ToastRootProps } from './types';
import { SHADCN_STYLE_IDS, SHADCN_STYLE_SCOPE, setupShadcnStyleScope } from '../style-scope';
import { TOAST_RADIUS, TOAST_ROOT_RECIPES } from './recipes';

function renderToastIcon(r: RendererHandle<any>, kind: ToastType, richColors: boolean) {
  if (kind === 'default') return null;
  const svgBase = {
    viewBox: '0 0 24 24',
    width: '16',
    height: '16',
    fill: 'none',
    stroke: 'currentColor',
    strokeWidth: 2,
    strokeLinecap: 'round' as const,
    strokeLinejoin: 'round' as const,
    'aria-hidden': 'true' as const,
  };
  if (kind === 'success') {
    return r.el(
      'span',
      {
        style: tw(
          'inline-flex shrink-0 items-center justify-center mt-0.5',
          richColors ? 'text-current' : 'text-foreground'
        ),
      },
      r.svg.root(svgBase, [
        r.svg.circle({ cx: 12, cy: 12, r: 10 }),
        r.svg.path({ d: 'm9 12 2 2 4-4' }),
      ])
    );
  }
  if (kind === 'info') {
    return r.el(
      'span',
      {
        style: tw(
          'inline-flex shrink-0 items-center justify-center mt-0.5',
          richColors ? 'text-current' : 'text-foreground'
        ),
      },
      r.svg.root(svgBase, [
        r.svg.circle({ cx: 12, cy: 12, r: 10 }),
        r.svg.path({ d: 'M12 16v-4' }),
        r.svg.path({ d: 'M12 8h.01' }),
      ])
    );
  }
  if (kind === 'warning') {
    return r.el(
      'span',
      {
        style: tw(
          'inline-flex shrink-0 items-center justify-center mt-0.5',
          richColors ? 'text-current' : 'text-foreground'
        ),
      },
      r.svg.root(svgBase, [
        r.svg.path({
          d: 'm21.73 18-8-14a2 2 0 0 0-3.48 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.73-3',
        }),
        r.svg.path({ d: 'M12 9v4' }),
        r.svg.path({ d: 'M12 17h.01' }),
      ])
    );
  }
  if (kind === 'error') {
    return r.el(
      'span',
      {
        style: tw(
          'inline-flex shrink-0 items-center justify-center mt-0.5',
          richColors ? 'text-current' : 'text-destructive'
        ),
      },
      r.svg.root(svgBase, [
        r.svg.circle({ cx: 12, cy: 12, r: 10 }),
        r.svg.path({ d: 'm15 9-6 6' }),
        r.svg.path({ d: 'm9 9 6 6' }),
      ])
    );
  }
  return r.el(
    'span',
    {
      style: tw(
        'inline-flex shrink-0 items-center justify-center mt-0.5 text-muted-foreground animate-spin'
      ),
    },
    r.svg.root(svgBase, [r.svg.path({ d: 'M21 12a9 9 0 1 1-6.219-8.56' })])
  );
}

export default definePrototype<ToastRootProps, ToastRootExposes>({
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
  name: 'shadcn-toast-root',
  setup(def) {
    const behavior = asToastRoot();
    const toastState = behavior.stateHandles!;
    const transitionState = behavior.getAsHookHandle!('asTransition')!.transitionState;
    setupShadcnStyleScope(def);
    def.props.define({
      richColors: { type: 'boolean', empty: 'fallback' },
    });
    def.props.setDefaults({ richColors: false, hideOverflow: false });
    // Observe the already resolved style scope without declaring a second owner.
    const style = def.state.enum('toastResolvedStyle', 'new-york-v4', {
      options: SHADCN_STYLE_IDS,
    });
    const selected = def.state.bool('toastHasStyleSelection', false);
    const swipeAxis = def.state.enum('toastSwipeAxis', 'x', { options: ['x', 'y'] as const });
    const sync = (run: RunHandle<ToastRootProps>) => {
      const next = run.context.tryRead(SHADCN_STYLE_SCOPE)?.style ?? null;
      style.set(next ?? 'new-york-v4', 'reason: observe Toast style scope');
      selected.set(next !== null, 'reason: observe Toast style selection presence');
      const dir = run.context.tryRead(TOAST_VIEWPORT_CONTEXT)?.swipeDirection ?? 'right';
      swipeAxis.set(dir === 'up' || dir === 'down' ? 'y' : 'x', 'reason: observe Toast swipe axis');
    };
    def.context.trySubscribe(SHADCN_STYLE_SCOPE, sync);
    def.context.trySubscribe(TOAST_VIEWPORT_CONTEXT, sync);
    def.lifecycle.onCreated(sync);
    def.lifecycle.onMounted(sync);
    def.lifecycle.onUpdated(sync);

    for (const profile of SHADCN_STYLE_IDS) {
      def.rule({
        when: (w) => w.all(w.state(selected).eq(true), w.state(style).eq(profile)),
        intent: (i) => i.feedback.style.use(TOAST_RADIUS[profile], TOAST_ROOT_RECIPES[profile]),
      });
    }
    for (const profile of ['luma', 'rhea'] as const) {
      def.rule({
        when: (w) =>
          w.all(
            w.state(selected).eq(true),
            w.state(style).eq(profile),
            w.not(w.meta('colorScheme').eq('dark'))
          ),
        intent: (i) => i.feedback.style.use(tw('ring-foreground/5')),
      });
      def.rule({
        when: (w) =>
          w.all(
            w.state(selected).eq(true),
            w.state(style).eq(profile),
            w.meta('colorScheme').eq('dark')
          ),
        intent: (i) => i.feedback.style.use(tw('ring-foreground/10')),
      });
    }
    def.rule({
      when: (w) => w.state(selected).eq(true),
      intent: (i) => i.feedback.style.use(tw('bg-popover text-popover-foreground')),
    });
    def.rule({
      when: (w) => w.state(selected).eq(false),
      intent: (i) => i.feedback.style.use(tw('rounded-md bg-background text-foreground')),
    });
    def.rule({
      when: (w) => w.all(w.state(toastState.type).eq('error'), w.prop('richColors').eq(false)),
      intent: (i) => i.feedback.style.use(tw('border-destructive/50')),
    });
    def.rule({
      when: (w) => w.all(w.state(toastState.type).eq('error'), w.prop('richColors').eq(true)),
      intent: (i) =>
        i.feedback.style.use(tw('border-destructive bg-destructive text-destructive-foreground')),
    });
    def.rule({
      when: (w) => w.all(w.state(toastState.type).eq('success'), w.prop('richColors').eq(true)),
      intent: (i) =>
        i.feedback.style.use(tw('border-primary/40 bg-secondary text-secondary-foreground')),
    });
    def.rule({
      when: (w) => w.all(w.state(toastState.type).eq('info'), w.prop('richColors').eq(true)),
      intent: (i) => i.feedback.style.use(tw('border-border bg-accent text-accent-foreground')),
    });
    def.rule({
      when: (w) => w.all(w.state(toastState.type).eq('warning'), w.prop('richColors').eq(true)),
      intent: (i) => i.feedback.style.use(tw('border-ring/50 bg-muted text-foreground')),
    });

    // Unified absolute coordinate space: cards never jump between relative and
    // absolute layout when collapsing or expanding. Transform and height
    // interpolate smoothly while z-index and order update immediately.
    def.feedback.style.use(
      tw(
        'absolute left-0 right-0 w-full border border-border shadow-[0_4px_12px_rgb(0_0_0/10%)] flex items-center gap-2.5 min-w-0 max-w-full p-4 text-start transition-[transform,opacity,height,visibility] duration-350 ease-[cubic-bezier(0.22,1,0.36,1)]'
      )
    );
    def.rule({
      when: (w) =>
        w.any(
          w.meta('preference.reducedMotion').eq('reduce'),
          w.state(toastState.swiping).eq(true)
        ),
      intent: (i) => i.feedback.style.use(tw('transition-none')),
    });
    // Anchor bottom stacks at bottom-0 with origin-top so behind cards always
    // peel upward by an exact 14px step regardless of frontHeight; mirror on top.
    def.rule({
      when: (w) =>
        w.any(
          w.state(toastState.position).eq('bottom-left'),
          w.state(toastState.position).eq('bottom-center'),
          w.state(toastState.position).eq('bottom-right')
        ),
      intent: (i) => i.feedback.style.use(tw('bottom-0 origin-top')),
    });
    def.rule({
      when: (w) =>
        w.any(
          w.state(toastState.position).eq('top-left'),
          w.state(toastState.position).eq('top-center'),
          w.state(toastState.position).eq('top-right')
        ),
      intent: (i) => i.feedback.style.use(tw('top-0 origin-bottom')),
    });
    def.rule({
      when: (w) => w.state(swipeAxis).eq('x'),
      intent: (i) => i.feedback.style.use(tw('translate-x-[calc(var(--pui-swipe-offset)*1px)]')),
    });
    def.rule({
      when: (w) => w.state(toastState.open).eq(true),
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
          w.state(toastState.open).eq(true),
          w.state(transitionState).eq('entering'),
          w.not(w.meta('preference.reducedMotion').eq('reduce'))
        ),
      intent: (i) => i.feedback.style.use(tw('animate-in fade-in-0 duration-300')),
    });
    // Front card sits at the anchor edge with full scale and natural height.
    def.rule({
      when: (w) =>
        w.all(
          w.state(toastState.open).eq(true),
          w.not(w.state(toastState.stackIndex).gte(1)),
          w.state(swipeAxis).eq('x')
        ),
      intent: (i) => i.feedback.style.use(tw('translate-y-0 scale-[1] opacity-100')),
    });
    def.rule({
      when: (w) =>
        w.all(
          w.state(toastState.open).eq(true),
          w.not(w.state(toastState.stackIndex).gte(1)),
          w.state(swipeAxis).eq('y')
        ),
      intent: (i) =>
        i.feedback.style.use(
          tw('translate-y-[calc(var(--pui-swipe-offset)*1px)] scale-[1] opacity-100')
        ),
    });
    // Collapsed back cards scale down in depth and clamp to the front card's
    // height so taller cards behind never bleed out around the front card.
    def.rule({
      when: (w) =>
        w.all(
          w.state(toastState.open).eq(true),
          w.state(toastState.expanded).eq(false),
          w.state(toastState.stackIndex).gte(1)
        ),
      intent: (i) =>
        i.feedback.style.use(
          tw(
            'scale-[calc(1_-_var(--pui-stack-index)*0.05)] opacity-[calc(1_-_var(--pui-stack-index)*0.08)]'
          )
        ),
    });
    def.rule({
      when: (w) =>
        w.all(
          w.state(toastState.open).eq(true),
          w.state(toastState.expanded).eq(false),
          w.state(toastState.stackIndex).gte(1),
          w.state(toastState.frontHeight).gte(1)
        ),
      intent: (i) =>
        i.feedback.style.use(tw('h-[calc(var(--pui-front-height)*1px)] overflow-hidden')),
    });
    def.rule({
      when: (w) =>
        w.all(
          w.state(toastState.open).eq(true),
          w.state(toastState.expanded).eq(false),
          w.state(toastState.stackIndex).gte(1),
          w.state(swipeAxis).eq('x'),
          w.any(
            w.state(toastState.position).eq('bottom-left'),
            w.state(toastState.position).eq('bottom-center'),
            w.state(toastState.position).eq('bottom-right')
          )
        ),
      intent: (i) => i.feedback.style.use(tw('translate-y-[calc(var(--pui-stack-index)*-14px)]')),
    });
    def.rule({
      when: (w) =>
        w.all(
          w.state(toastState.open).eq(true),
          w.state(toastState.expanded).eq(false),
          w.state(toastState.stackIndex).gte(1),
          w.state(swipeAxis).eq('y'),
          w.any(
            w.state(toastState.position).eq('bottom-left'),
            w.state(toastState.position).eq('bottom-center'),
            w.state(toastState.position).eq('bottom-right')
          )
        ),
      intent: (i) =>
        i.feedback.style.use(
          tw('translate-y-[calc(var(--pui-stack-index)*-14px_+_var(--pui-swipe-offset)*1px)]')
        ),
    });
    def.rule({
      when: (w) =>
        w.all(
          w.state(toastState.open).eq(true),
          w.state(toastState.expanded).eq(false),
          w.state(toastState.stackIndex).gte(1),
          w.state(swipeAxis).eq('x'),
          w.any(
            w.state(toastState.position).eq('top-left'),
            w.state(toastState.position).eq('top-center'),
            w.state(toastState.position).eq('top-right')
          )
        ),
      intent: (i) => i.feedback.style.use(tw('translate-y-[calc(var(--pui-stack-index)*14px)]')),
    });
    def.rule({
      when: (w) =>
        w.all(
          w.state(toastState.open).eq(true),
          w.state(toastState.expanded).eq(false),
          w.state(toastState.stackIndex).gte(1),
          w.state(swipeAxis).eq('y'),
          w.any(
            w.state(toastState.position).eq('top-left'),
            w.state(toastState.position).eq('top-center'),
            w.state(toastState.position).eq('top-right')
          )
        ),
      intent: (i) =>
        i.feedback.style.use(
          tw('translate-y-[calc(var(--pui-stack-index)*14px_+_var(--pui-swipe-offset)*1px)]')
        ),
    });
    // Expanded stack translates each card to its measured cumulative offset.
    def.rule({
      when: (w) =>
        w.all(
          w.state(toastState.open).eq(true),
          w.state(toastState.expanded).eq(true),
          w.state(toastState.stackIndex).gte(1)
        ),
      intent: (i) => i.feedback.style.use(tw('scale-[1] opacity-100')),
    });
    def.rule({
      when: (w) =>
        w.all(
          w.state(toastState.open).eq(true),
          w.state(toastState.expanded).eq(true),
          w.state(toastState.stackIndex).gte(1),
          w.state(swipeAxis).eq('x'),
          w.any(
            w.state(toastState.position).eq('bottom-left'),
            w.state(toastState.position).eq('bottom-center'),
            w.state(toastState.position).eq('bottom-right')
          )
        ),
      intent: (i) => i.feedback.style.use(tw('translate-y-[calc(var(--pui-stack-offset)*-1px)]')),
    });
    def.rule({
      when: (w) =>
        w.all(
          w.state(toastState.open).eq(true),
          w.state(toastState.expanded).eq(true),
          w.state(toastState.stackIndex).gte(1),
          w.state(swipeAxis).eq('y'),
          w.any(
            w.state(toastState.position).eq('bottom-left'),
            w.state(toastState.position).eq('bottom-center'),
            w.state(toastState.position).eq('bottom-right')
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
          w.state(toastState.open).eq(true),
          w.state(toastState.expanded).eq(true),
          w.state(toastState.stackIndex).gte(1),
          w.state(swipeAxis).eq('x'),
          w.any(
            w.state(toastState.position).eq('top-left'),
            w.state(toastState.position).eq('top-center'),
            w.state(toastState.position).eq('top-right')
          )
        ),
      intent: (i) => i.feedback.style.use(tw('translate-y-[calc(var(--pui-stack-offset)*1px)]')),
    });
    def.rule({
      when: (w) =>
        w.all(
          w.state(toastState.open).eq(true),
          w.state(toastState.expanded).eq(true),
          w.state(toastState.stackIndex).gte(1),
          w.state(swipeAxis).eq('y'),
          w.any(
            w.state(toastState.position).eq('top-left'),
            w.state(toastState.position).eq('top-center'),
            w.state(toastState.position).eq('top-right')
          )
        ),
      intent: (i) =>
        i.feedback.style.use(
          tw('translate-y-[calc(var(--pui-stack-offset)*1px_+_var(--pui-swipe-offset)*1px)]')
        ),
    });
    // Overflow cards beyond visibleToasts softly fade out and leave Tab order.
    def.rule({
      when: (w) => w.all(w.state(toastState.open).eq(true), w.state(toastState.limited).eq(true)),
      intent: (i) => i.feedback.style.use(tw('pointer-events-none opacity-0 invisible')),
    });
    // Presence may retain a closed view through its leave interval. Keep it
    // painted below live messages without reserving their anchor, fading out
    // from its release swipe displacement when swipe-dismissed.
    def.rule({
      when: (w) => w.state(toastState.open).eq(false),
      intent: (i) => i.feedback.style.use(tw('z-0 pointer-events-none')),
    });
    def.rule({
      when: (w) =>
        w.all(w.state(toastState.open).eq(false), w.state(transitionState).eq('leaving')),
      intent: (i) => i.feedback.style.use(tw('opacity-0 scale-[0.95]')),
    });

    let renderTask: DelayTask | null = null;
    const clearRenderTask = () => {
      renderTask?.cancel();
      renderTask = null;
    };
    toastState.type.watch((run, event) => {
      if (event.type !== 'next') return;
      renderTask?.cancel();
      renderTask = delay(0, () => {
        renderTask = null;
        run.update();
      });
    });
    def.props.watch(['richColors'], (run) => {
      clearRenderTask();
      run.update();
    });
    def.lifecycle.onBeforeDispose(clearRenderTask);
    def.lifecycle.onUnmounted(clearRenderTask);

    return (r) => {
      const icon = renderToastIcon(
        r,
        toastState.type.get(),
        Boolean(r.read.props.get().richColors)
      );
      if (!icon) return r.el('div', { style: tw('grid gap-1 min-w-0 flex-1') }, r.slot());
      return [icon, r.el('div', { style: tw('grid gap-1 min-w-0 flex-1') }, r.slot())];
    };
  },
});
