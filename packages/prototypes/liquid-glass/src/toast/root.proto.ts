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
    strokeWidth: 2,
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
  name: 'liquid-glass-toast-root',
  setup(def) {
    const behavior = asToastRoot();
    const state = behavior.stateHandles!;
    const transitionState = behavior.getAsHookHandle!('asTransition')!.transitionState;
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
      when: (w) =>
        w.any(w.meta('preference.reducedMotion').eq('reduce'), w.state(state.swiping).eq(true)),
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
    // Without live glass (opaque opt-out, increased contrast, forced colors, or
    // collapsed behind cards that withhold glass to avoid glass-on-glass), give
    // the card a crisp hairline edge so stacked contours stay legible.
    def.rule({
      when: (w) =>
        w.any(
          w.prop('material').eq('opaque'),
          w.meta('preference.contrast').eq('more'),
          w.meta('preference.forcedColors').eq('active'),
          w.meta('preference.reducedTransparency').eq('reduce'),
          w.all(w.state(state.expanded).eq(false), w.state(state.stackIndex).gte(1))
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
    // Avoid glass-on-glass refusal when cards overlap in collapsed stack mode:
    // only the front card claims liquid-glass while collapsed; once expanded
    // with physical gap separation, every visible open card shows live glass.
    def.rule({
      when: (w) =>
        w.all(
          w.state(state.open).eq(true),
          w.state(state.limited).eq(false),
          w.prop('material').eq('auto'),
          w.not(w.meta('preference.reducedTransparency').eq('reduce')),
          w.not(w.meta('preference.forcedColors').eq('active')),
          w.any(w.not(w.state(state.stackIndex).gte(1)), w.state(state.expanded).eq(true))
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
    def.rule({
      when: (w) =>
        w.all(
          w.state(state.open).eq(true),
          w.state(transitionState).eq('entering'),
          w.not(w.meta('preference.reducedMotion').eq('reduce'))
        ),
      intent: (i) => i.feedback.style.use(tw('animate-in fade-in-0 duration-300')),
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
      when: (w) => w.all(w.state(state.open).eq(false), w.state(transitionState).eq('leaving')),
      intent: (i) => i.feedback.style.use(tw('animate-out fade-out-0 zoom-out-95')),
    });

    let renderTask: DelayTask | null = null;
    const clearRenderTask = () => {
      renderTask?.cancel();
      renderTask = null;
    };
    state.type.watch((run, event) => {
      if (event.type !== 'next') return;
      renderTask?.cancel();
      renderTask = delay(0, () => {
        renderTask = null;
        run.update();
      });
    });
    def.lifecycle.onBeforeDispose(clearRenderTask);
    def.lifecycle.onUnmounted(clearRenderTask);
    return (r) => {
      const icon = renderGlassToastIcon(r, state.type.get());
      if (!icon) return r.el('div', { style: tw('grid gap-1.5 min-w-0 flex-1') }, r.slot());
      return [icon, r.el('div', { style: tw('grid gap-1.5 min-w-0 flex-1') }, r.slot())];
    };
  },
});
