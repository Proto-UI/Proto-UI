import type {
  ResizableRootProps,
  ResizableRootExposes,
  ResizablePanelProps,
  ResizablePanelExposes,
  ResizableHandleProps,
  ResizableHandleExposes,
} from '@proto.ui/prototypes-base/resizable';
import { definePrototype, tw, delay, type RunHandle } from '@proto.ui/core';
import {
  asResizableRoot,
  asResizablePanel,
  asResizableHandle,
  RESIZABLE_CONTEXT,
} from '@proto.ui/prototypes-base/resizable';
export type * from '@proto.ui/prototypes-base/resizable';

export type DuostrapResizableHandleProps = ResizableHandleProps & {
  /** Optional recessed grip badge inside the single handle owner. */
  withHandle?: boolean;
};

// Proto extension: no Resizable component existed in Duostrap.
// Base retains its ratios, direction, keyboard input and host AxisInput lease.
export const resizableRoot = definePrototype<ResizableRootProps, ResizableRootExposes>({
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
  name: 'duostrap-resizable-root',
  modules: asResizableRoot.modules,
  setup(def) {
    const inherited = asResizableRoot();
    def.feedback.style.use(
      tw(
        'h-full w-full min-w-0 min-h-0 max-w-full font-sans text-foreground text-[14px] leading-[20px]'
      )
    );
    return inherited.render;
  },
});
export { resizableRoot as duostrapResizableRoot };

export const resizablePanel = definePrototype<ResizablePanelProps, ResizablePanelExposes>({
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
  name: 'duostrap-resizable-panel',
  modules: asResizablePanel.modules,
  setup(def) {
    const inherited = asResizablePanel();
    def.feedback.style.use(tw('min-w-0 min-h-0 overflow-hidden text-inherit'));
    return inherited.render;
  },
});
export { resizablePanel as duostrapResizablePanel };

export const resizableHandle = definePrototype<
  DuostrapResizableHandleProps,
  ResizableHandleExposes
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
  name: 'duostrap-resizable-handle',
  modules: asResizableHandle.modules,
  setup(def) {
    const inherited = asResizableHandle();
    const state = inherited.stateHandles!;
    const axis = def.state.string('duostrapResizableAxis', 'horizontal');
    let mounted = false;
    let pending: { cancel(): void } | null = null;
    let renderedAxis: string | null = null;
    let renderedWithHandle: boolean | null = null;
    const refresh = (run: RunHandle<DuostrapResizableHandleProps>) => {
      if (!mounted) return;
      pending?.cancel();
      pending = delay(0, () => {
        pending = null;
        if (mounted) run.update();
      });
    };
    const flushIfDiverged = (run: RunHandle<DuostrapResizableHandleProps>) => {
      if (
        renderedAxis !== axis.get() ||
        renderedWithHandle !== Boolean(run.props.get().withHandle)
      ) {
        refresh(run);
      }
    };
    const syncAxis = (run: RunHandle<DuostrapResizableHandleProps>) => {
      const nextAxis = run.context.read(RESIZABLE_CONTEXT).orientation;
      if (axis.get() !== nextAxis) {
        axis.set(nextAxis, 'resizable owner axis');
        refresh(run);
      }
    };
    def.context.subscribe(RESIZABLE_CONTEXT, syncAxis);
    def.lifecycle.onCreated(syncAxis);
    def.props.define({ withHandle: { type: 'boolean', empty: 'fallback' } });
    def.props.setDefaults({ withHandle: false });
    def.props.watch(['withHandle'], refresh);
    def.feedback.style.use(
      tw(
        'relative flex shrink-0 items-center justify-center basis-[6px] border border-[#ccc] bg-[#f5f5f5_linear-gradient(#fff,#e6e6e6)_0_0_repeat-x] shadow-[inset_0_1px_0_rgb(255_255_255/20%),0_1px_2px_rgb(0_0_0/5%)] text-muted-foreground outline-none select-none touch-none transition-[border,box-shadow]'
      )
    );
    def.rule({
      when: (w) =>
        w.all(w.state(state.orientation).eq('vertical'), w.state(state.disabled).eq(false)),
      intent: (i) => i.feedback.style.use(tw('cursor-ew-resize')),
    });
    def.rule({
      when: (w) =>
        w.all(w.state(state.orientation).eq('horizontal'), w.state(state.disabled).eq(false)),
      intent: (i) => i.feedback.style.use(tw('cursor-ns-resize')),
    });
    def.rule({
      when: (w) => w.state(state.focusVisible).eq(true),
      intent: (i) =>
        i.feedback.style.use(
          tw(
            'z-10 border-[rgb(82_168_236/80%)] shadow-[inset_0_1px_1px_rgb(0_0_0/7.5%),0_0_8px_rgb(82_168_236/60%)] forced-colors-focus-outline'
          )
        ),
    });
    def.rule({
      when: (w) => w.state(state.disabled).eq(true),
      intent: (i) =>
        i.feedback.style.use(tw('bg-[#e6e6e6] opacity-65 cursor-not-allowed shadow-none')),
    });
    def.lifecycle.onMounted((run) => {
      mounted = true;
      syncAxis(run);
      flushIfDiverged(run);
    });
    def.lifecycle.onUpdated((run) => {
      syncAxis(run);
      flushIfDiverged(run);
    });
    def.lifecycle.onUnmounted(() => {
      mounted = false;
      pending?.cancel();
      pending = null;
    });
    def.lifecycle.onBeforeDispose(() => {
      mounted = false;
      pending?.cancel();
      pending = null;
    });
    return (r) => {
      const currentAxis = axis.get();
      const currentWithHandle = Boolean(r.read.props.get().withHandle);
      renderedAxis = currentAxis;
      renderedWithHandle = currentWithHandle;
      const vertical = currentAxis === 'vertical';
      const hitArea = r.el('span', {
        style: vertical
          ? tw('absolute block left-0 top-1/2 -translate-y-1/2 w-full h-4 z-10 select-none')
          : tw('absolute block top-0 left-1/2 -translate-x-1/2 h-full w-4 z-10 select-none'),
      });
      if (!currentWithHandle) {
        const base = inherited.render ? inherited.render(r) : r.slot();
        return Array.isArray(base) ? [hitArea, ...base] : [hitArea, base];
      }
      return [
        hitArea,
        r.el(
          'div',
          {
            style: vertical
              ? tw(
                  'z-10 flex shrink-0 h-3 w-5 items-center justify-center rounded-[3px] border border-[#bbb] bg-[#f5f5f5_linear-gradient(#fff,#e6e6e6)_0_0_repeat-x] shadow-[inset_0_1px_0_#fff] text-muted-foreground select-none'
                )
              : tw(
                  'z-10 flex shrink-0 h-5 w-3 items-center justify-center rounded-[3px] border border-[#bbb] bg-[#f5f5f5_linear-gradient(#fff,#e6e6e6)_0_0_repeat-x] shadow-[inset_0_1px_0_#fff] text-muted-foreground select-none'
                ),
          },
          r.el(
            'span',
            { style: tw('block size-2.5') },
            r.svg.root(
              {
                viewBox: '0 0 24 24',
                width: '100%',
                height: '100%',
                'aria-hidden': 'true',
                fill: 'none',
                stroke: 'currentColor',
                strokeWidth: 2,
                strokeLinecap: 'round',
              },
              r.svg.path({
                d: vertical
                  ? 'M8 9h.01M12 9h.01M16 9h.01M8 15h.01M12 15h.01M16 15h.01'
                  : 'M9 8h.01M9 12h.01M9 16h.01M15 8h.01M15 12h.01M15 16h.01',
              })
            )
          )
        ),
        r.slot(),
      ];
    };
  },
});
export { resizableHandle as duostrapResizableHandle };
