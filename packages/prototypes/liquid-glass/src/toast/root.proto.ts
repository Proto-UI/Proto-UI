import {
  definePrototype,
  delay,
  tw,
  type DelayTask,
  type RendererHandle,
  type RunHandle,
} from '@proto.ui/core';
import type { PropsBaseType } from '@proto.ui/types';
import {
  asToastRoot,
  TOAST_VIEWPORT_CONTEXT,
  type ToastRootProps as BaseToastRootProps,
  type ToastRootExposes,
  type ToastType,
} from '@proto.ui/prototypes-base/toast';
import { EDGE } from '../overlay-surface';
import { TYPE_BODY, TYPE_FINE_BODY } from '../type-scale';

export type LiquidGlassToastMaterial = 'auto' | 'opaque';
export type LiquidGlassToastProminence = 'regular' | 'prominent' | 'destructive';

export type ToastRootProps = BaseToastRootProps & {
  material?: LiquidGlassToastMaterial;
  prominence?: LiquidGlassToastProminence;
};

function renderGlassToastIcon(
  r: Pick<RendererHandle<PropsBaseType>, 'el' | 'svg'>,
  kind: ToastType
) {
  if (kind === 'default') return null;
  const svgBase = {
    viewBox: '0 0 24 24',
    width: '16',
    height: '16',
    fill: 'none',
    stroke: 'currentColor',
    strokeWidth: 1.7,
    strokeLinecap: 'round' as const,
    strokeLinejoin: 'round' as const,
    'aria-hidden': 'true' as const,
  };
  if (kind === 'success') {
    return r.el(
      'span',
      { style: tw('inline-flex shrink-0 items-center justify-center mt-0.5 text-primary-ink') },
      r.svg.root(svgBase, [
        r.svg.circle({ cx: 12, cy: 12, r: 10 }),
        r.svg.path({ d: 'm9 12 2 2 4-4' }),
      ])
    );
  }
  if (kind === 'info') {
    return r.el(
      'span',
      { style: tw('inline-flex shrink-0 items-center justify-center mt-0.5 text-primary-ink') },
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
      { style: tw('inline-flex shrink-0 items-center justify-center mt-0.5 text-foreground') },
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
      { style: tw('inline-flex shrink-0 items-center justify-center mt-0.5 text-destructive-ink') },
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
  name: 'liquid-glass-toast-root',
  setup(def) {
    const behavior = asToastRoot();
    const state = behavior.stateHandles!;
    const transition = behavior.getAsHookHandle!('asTransition')!;
    transition.configure({ appear: true, enterDuration: 380, leaveDuration: 260 });
    const transitionState = transition.transitionState;
    def.props.define({
      material: { type: 'enum', empty: 'fallback', options: ['auto', 'opaque'] },
      prominence: {
        type: 'enum',
        empty: 'fallback',
        options: ['regular', 'prominent', 'destructive'],
      },
    });
    def.props.setDefaults({ material: 'auto', prominence: 'regular', hideOverflow: false });

    const swipeAxis = def.state.enum('toastSwipeAxis', 'x', { options: ['x', 'y'] as const });
    const syncAxis = (run: RunHandle<ToastRootProps>) => {
      const dir = run.context.tryRead(TOAST_VIEWPORT_CONTEXT)?.swipeDirection ?? 'right';
      swipeAxis.set(dir === 'up' || dir === 'down' ? 'y' : 'x', 'reason: observe Toast swipe axis');
    };
    def.context.trySubscribe(TOAST_VIEWPORT_CONTEXT, syncAxis);
    def.lifecycle.onCreated(syncAxis);
    def.lifecycle.onMounted(syncAxis);

    // Borderless Apple notification banner: iOS uses generous 26px corners and
    // 17px body scale; macOS (fine) tightens to 18px corners and 13px body.
    // Glass draws its own edge; hairline borders appear only without glass.
    def.feedback.style.use(
      tw(
        'absolute left-0 right-0 w-full rounded-[26px] bg-secondary text-secondary-foreground shadow-xl flex items-start gap-3 min-w-0 max-w-full px-4 py-3.5 text-start font-sans transition-[transform,opacity,height,visibility] duration-380 ease-[cubic-bezier(0.2,0.1,0.25,1.09)]',
        TYPE_BODY
      )
    );
    def.rule({
      when: (w) => w.meta('preference.controlProfile').eq('fine'),
      intent: (i) => i.feedback.style.use(tw('rounded-[18px] px-3.5 py-3', TYPE_FINE_BODY)),
    });
    def.rule({
      when: (w) => w.meta('preference.reducedMotion').eq('reduce'),
      intent: (i) => i.feedback.style.use(tw('transition-none animate-none')),
    });
    def.rule({
      when: (w) => w.state(state.swiping).eq(true),
      intent: (i) => i.feedback.style.use(tw('transition-none')),
    });
    def.rule({
      when: (w) =>
        w.any(
          w.prop('prominence').eq('prominent'),
          w.prop('prominence').eq('destructive'),
          w.all(
            w.prop('prominence').eq('regular'),
            w.any(
              w.state(state.type).eq('success'),
              w.state(state.type).eq('info'),
              w.state(state.type).eq('error')
            )
          )
        ),
      intent: (i) => i.feedback.style.use(tw('shadow-2xl')),
    });
    // Glass draws its own optical rim. Hairline borders appear ONLY when glass
    // is absent (opaque opt-out, increased contrast, forced colors, or reduced
    // transparency)—never on stacked behind cards in live glass mode.
    def.rule({
      when: (w) =>
        w.any(
          w.prop('material').eq('opaque'),
          w.meta('preference.contrast').eq('more'),
          w.meta('preference.forcedColors').eq('active'),
          w.meta('preference.reducedTransparency').eq('reduce')
        ),
      intent: (i) => i.feedback.style.use(tw(EDGE)),
    });
    def.rule({
      when: (w) =>
        w.all(
          w.any(
            w.prop('material').eq('opaque'),
            w.meta('preference.contrast').eq('more'),
            w.meta('preference.forcedColors').eq('active'),
            w.meta('preference.reducedTransparency').eq('reduce')
          ),
          w.any(
            w.prop('prominence').eq('prominent'),
            w.all(
              w.prop('prominence').eq('regular'),
              w.any(w.state(state.type).eq('success'), w.state(state.type).eq('info'))
            )
          )
        ),
      intent: (i) => i.feedback.style.use(tw('border-primary')),
    });
    def.rule({
      when: (w) =>
        w.all(
          w.any(
            w.prop('material').eq('opaque'),
            w.meta('preference.contrast').eq('more'),
            w.meta('preference.forcedColors').eq('active'),
            w.meta('preference.reducedTransparency').eq('reduce')
          ),
          w.any(
            w.prop('prominence').eq('destructive'),
            w.all(w.prop('prominence').eq('regular'), w.state(state.type).eq('error'))
          )
        ),
      intent: (i) => i.feedback.style.use(tw('border-destructive')),
    });

    def.feedback.material.declare({
      version: 2,
      shape: { kind: 'rounded-rect', geometry: 'style' },
      source: { kind: 'in-app-backdrop' },
      fallback: { fill: 'style', foreground: 'style' },
    });
    // Every visible open notification card (front and stacked behind cards alike,
    // collapsed or expanded) claims live liquid-glass; overflow cards withdraw it.
    def.rule({
      when: (w) =>
        w.all(
          w.state(state.open).eq(true),
          w.state(state.limited).eq(false),
          w.prop('material').eq('auto'),
          w.not(w.meta('preference.reducedTransparency').eq('reduce')),
          w.not(w.meta('preference.forcedColors').eq('active'))
        ),
      intent: (i) => i.feedback.material.use({ intent: 'liquid-glass' }),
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
    // Natural edge-anchored spring entrance: bottom viewports launch upward from
    // below; top viewports drop downward from above (never a plain static fade).
    def.rule({
      when: (w) =>
        w.all(
          w.state(state.open).eq(true),
          w.state(transitionState).eq('entering'),
          w.not(w.meta('preference.reducedMotion').eq('reduce')),
          w.any(
            w.state(state.position).eq('bottom-left'),
            w.state(state.position).eq('bottom-center'),
            w.state(state.position).eq('bottom-right')
          )
        ),
      intent: (i) => i.feedback.style.use(tw('animate-in-from-bottom duration-380')),
    });
    def.rule({
      when: (w) =>
        w.all(
          w.state(state.open).eq(true),
          w.state(transitionState).eq('entering'),
          w.not(w.meta('preference.reducedMotion').eq('reduce')),
          w.any(
            w.state(state.position).eq('top-left'),
            w.state(state.position).eq('top-center'),
            w.state(state.position).eq('top-right')
          )
        ),
      intent: (i) => i.feedback.style.use(tw('animate-in-from-top duration-380')),
    });
    def.rule({
      when: (w) =>
        w.all(
          w.state(state.open).eq(true),
          w.not(w.state(state.stackIndex).gte(1)),
          w.state(swipeAxis).eq('x')
        ),
      intent: (i) => i.feedback.style.use(tw('translate-y-0 scale-[1]')),
    });
    def.rule({
      when: (w) =>
        w.all(
          w.state(state.open).eq(true),
          w.not(w.state(state.stackIndex).gte(1)),
          w.state(swipeAxis).eq('y')
        ),
      intent: (i) =>
        i.feedback.style.use(tw('translate-y-[calc(var(--pui-swipe-offset)*1px)] scale-[1]')),
    });
    // Apple notification deck peel: 6% scale step and 15% opacity falloff.
    def.rule({
      when: (w) =>
        w.all(
          w.state(state.open).eq(true),
          w.state(state.expanded).eq(false),
          w.state(state.stackIndex).gte(1)
        ),
      intent: (i) =>
        i.feedback.style.use(
          tw(
            'scale-[calc(1_-_var(--pui-stack-index)*0.06)] opacity-[calc(1_-_var(--pui-stack-index)*0.15)]'
          )
        ),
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
      intent: (i) => i.feedback.style.use(tw('scale-[1]')),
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
      when: (w) =>
        w.all(
          w.state(state.open).eq(false),
          w.state(transitionState).eq('leaving'),
          w.not(w.meta('preference.reducedMotion').eq('reduce')),
          w.any(
            w.state(state.position).eq('bottom-left'),
            w.state(state.position).eq('bottom-center'),
            w.state(state.position).eq('bottom-right')
          )
        ),
      intent: (i) => i.feedback.style.use(tw('animate-out-to-bottom duration-300')),
    });
    def.rule({
      when: (w) =>
        w.all(
          w.state(state.open).eq(false),
          w.state(transitionState).eq('leaving'),
          w.not(w.meta('preference.reducedMotion').eq('reduce')),
          w.any(
            w.state(state.position).eq('top-left'),
            w.state(state.position).eq('top-center'),
            w.state(state.position).eq('top-right')
          )
        ),
      intent: (i) => i.feedback.style.use(tw('animate-out-to-top duration-300')),
    });

    let renderTask: DelayTask | null = null;
    let collapsedBehind = false;
    const clearRenderTask = () => {
      renderTask?.cancel();
      renderTask = null;
    };
    const scheduleRender = (run: RunHandle<ToastRootProps>) => {
      renderTask?.cancel();
      renderTask = delay(0, () => {
        renderTask = null;
        run.update();
      });
    };
    const syncContentVisibility = (run: RunHandle<ToastRootProps>) => {
      const next = !state.expanded.get() && state.stackIndex.get() >= 1;
      if (next === collapsedBehind) return;
      collapsedBehind = next;
      scheduleRender(run);
    };
    state.type.watch((run, event) => {
      if (event.type !== 'next') return;
      scheduleRender(run);
    });
    state.expanded.watch((run, event) => {
      if (event.type === 'next') syncContentVisibility(run);
    });
    state.stackIndex.watch((run, event) => {
      if (event.type === 'next') syncContentVisibility(run);
    });
    def.lifecycle.onCreated((run) => {
      collapsedBehind = !state.expanded.get() && state.stackIndex.get() >= 1;
    });
    def.lifecycle.onMounted(syncContentVisibility);
    def.lifecycle.onBeforeDispose(clearRenderTask);
    def.lifecycle.onUnmounted(clearRenderTask);
    return (r) => {
      const icon = renderGlassToastIcon(r, state.type.get());
      const wrapperStyle = collapsedBehind
        ? tw('flex items-start gap-3 min-w-0 flex-1 opacity-0 pointer-events-none transition-none')
        : tw('flex items-start gap-3 min-w-0 flex-1 opacity-100 transition-opacity duration-200');
      const body = r.el('div', { style: tw('grid gap-1.5 min-w-0 flex-1') }, r.slot());
      return r.el('div', { style: wrapperStyle }, icon ? [icon, body] : body);
    };
  },
});
