import { defineHook, tw, type RunHandle, type State } from '@proto.ui/core';
import {
  TOAST_VIEWPORT_CONTEXT,
  type ToastRootAsHookContract,
  type ToastRootExposes,
  type ToastRootProps as BaseToastRootProps,
  type ToastViewportAsHookContract,
  type ToastViewportExposes,
  type ToastViewportProps,
} from '@proto.ui/prototypes-base/toast';

type DuostrapToastVariant = 'default' | 'info' | 'success' | 'error';

type ToastRootPaintProps = BaseToastRootProps & {
  variant?: DuostrapToastVariant;
};

const DUOSTRAP_TOAST_VARIANTS: readonly DuostrapToastVariant[] = [
  'default',
  'info',
  'success',
  'error',
];

type ToastRootPaintOptions = {
  state: ToastRootAsHookContract['state'];
  transitionState: ToastRootAsHookContract['asHooks']['asTransition']['transitionState'];
};

export const useToastRootPaint = defineHook<
  ToastRootPaintProps,
  ToastRootExposes,
  {},
  ToastRootPaintOptions
>({
  name: 'duostrap-toast-root-paint',
  setup(def, { state, transitionState }) {
    def.props.define({
      variant: {
        type: 'enum',
        empty: 'fallback',
        options: ['default', 'info', 'success', 'error'],
      },
    });
    def.props.setDefaults({ variant: 'default', hideOverflow: false });

    const swipeAxis = def.state.enum('toastSwipeAxis', 'x', { options: ['x', 'y'] as const });
    const syncAxis = (run: RunHandle<ToastRootPaintProps>) => {
      const dir = run.context.tryRead(TOAST_VIEWPORT_CONTEXT)?.swipeDirection ?? 'right';
      swipeAxis.set(dir === 'up' || dir === 'down' ? 'y' : 'x', 'reason: observe Toast swipe axis');
    };
    def.context.trySubscribe(TOAST_VIEWPORT_CONTEXT, syncAxis);
    def.lifecycle.onCreated(syncAxis);
    def.lifecycle.onMounted(syncAxis);

    // Toast is a Proto extension, not a Bootstrap plugin. Preserve the pinned
    // .alert geometry and warning default while supporting Base type and variant projections.
    def.feedback.style.use(
      tw(
        'absolute left-0 right-0 w-full min-w-0 max-w-full rounded-[4px] border pl-[14px] pr-[35px] py-[8px] font-sans text-[14px] leading-[20px] shadow-[0_1px_3px_rgb(0_0_0/10%)] text-start transition-[transform,opacity,height,visibility] duration-200 ease-out'
      )
    );
    def.rule({
      when: (w) =>
        w.any(w.meta('preference.reducedMotion').eq('reduce'), w.state(state.swiping).eq(true)),
      intent: (i) => i.feedback.style.use(tw('transition-none')),
    });
    def.rule({
      when: (w) =>
        w.all(
          w.prop('variant').eq('default'),
          w.any(w.state(state.type).eq('default'), w.state(state.type).eq('warning'))
        ),
      intent: (i) =>
        i.feedback.style.use(
          tw('border-[#fbeed5] bg-[#fcf8e3] text-paint-[#c09853_0_1px_0_rgb(255_255_255/50%)]')
        ),
    });
    def.rule({
      when: (w) =>
        w.any(
          w.prop('variant').eq('info'),
          w.all(
            w.prop('variant').eq('default'),
            w.any(w.state(state.type).eq('info'), w.state(state.type).eq('loading'))
          )
        ),
      intent: (i) => i.feedback.style.use(tw('border-[#ccc] bg-[#d9edf7] text-[#005580]')),
    });
    def.rule({
      when: (w) =>
        w.any(
          w.prop('variant').eq('success'),
          w.all(w.prop('variant').eq('default'), w.state(state.type).eq('success'))
        ),
      intent: (i) =>
        i.feedback.style.use(
          tw(
            'border-[rgb(0_0_0/10%)_rgb(0_0_0/10%)_rgb(0_0_0/25%)_rgb(0_0_0/10%)] bg-[#5bb75b_linear-gradient(#62c462,#51a351)_0_0_repeat-x] text-paint-[#fff_0_-1px_0_rgb(0_0_0/25%)]'
          )
        ),
    });
    def.rule({
      when: (w) =>
        w.any(
          w.prop('variant').eq('error'),
          w.all(w.prop('variant').eq('default'), w.state(state.type).eq('error'))
        ),
      intent: (i) => i.feedback.style.use(tw('border-[#953b39] bg-destructive/15 text-[#953b39]')),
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
        i.feedback.style.use(
          tw(
            'scale-[calc(1_-_var(--pui-stack-index)*0.04)] opacity-[calc(1_-_var(--pui-stack-index)*0.08)]'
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
      intent: (i) => i.feedback.style.use(tw('translate-y-[calc(var(--pui-stack-index)*-10px)]')),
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
          tw('translate-y-[calc(var(--pui-stack-index)*-10px_+_var(--pui-swipe-offset)*1px)]')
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
      intent: (i) => i.feedback.style.use(tw('translate-y-[calc(var(--pui-stack-index)*10px)]')),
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
          tw('translate-y-[calc(var(--pui-stack-index)*10px_+_var(--pui-swipe-offset)*1px)]')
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
  },
});

const VIEWPORT_TOP_LEFT = tw('top-6 left-6');
const VIEWPORT_TOP_CENTER = tw('top-6 left-1/2 -translate-x-1/2');
const VIEWPORT_TOP_RIGHT = tw('top-6 right-6');
const VIEWPORT_BOTTOM_LEFT = tw('bottom-6 left-6');
const VIEWPORT_BOTTOM_CENTER = tw('bottom-6 left-1/2 -translate-x-1/2');
const VIEWPORT_BOTTOM_RIGHT = tw('bottom-6 right-6');

export const useToastViewportPaint = defineHook<
  ToastViewportProps,
  ToastViewportExposes,
  {},
  { state: ToastViewportAsHookContract['state'] }
>({
  name: 'duostrap-toast-viewport-paint',
  setup(def, { state }) {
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
    def.rule({
      when: (w) => w.state(state.position).eq('top-left'),
      intent: (i) => i.feedback.style.use(VIEWPORT_TOP_LEFT),
    });
    def.rule({
      when: (w) => w.state(state.position).eq('top-center'),
      intent: (i) => i.feedback.style.use(VIEWPORT_TOP_CENTER),
    });
    def.rule({
      when: (w) => w.state(state.position).eq('top-right'),
      intent: (i) => i.feedback.style.use(VIEWPORT_TOP_RIGHT),
    });
    def.rule({
      when: (w) => w.state(state.position).eq('bottom-left'),
      intent: (i) => i.feedback.style.use(VIEWPORT_BOTTOM_LEFT),
    });
    def.rule({
      when: (w) => w.state(state.position).eq('bottom-center'),
      intent: (i) => i.feedback.style.use(VIEWPORT_BOTTOM_CENTER),
    });
    def.rule({
      when: (w) => w.state(state.position).eq('bottom-right'),
      intent: (i) => i.feedback.style.use(VIEWPORT_BOTTOM_RIGHT),
    });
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
  },
});
