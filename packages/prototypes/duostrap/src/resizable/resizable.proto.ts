import type {
  ResizableRootProps,
  ResizableRootExposes,
  ResizablePanelProps,
  ResizablePanelExposes,
  ResizableHandleProps,
  ResizableHandleExposes,
} from '@proto.ui/prototypes-base/resizable';
import { definePrototype, tw, type ContextKey, type Prototype } from '@proto.ui/core/authoring';
import {
  asResizableRoot,
  asResizablePanel,
  asResizableHandle,
  RESIZABLE_CONTEXT,
} from '@proto.ui/prototypes-base/resizable';
import { useResizableHandlePaint } from './paint';
export type * from '@proto.ui/prototypes-base/resizable';

export type DuostrapResizableHandleProps = ResizableHandleProps & {
  /** Optional recessed grip badge inside the single handle owner. */
  withHandle?: boolean;
};

// Proto extension: no Resizable component existed in Duostrap.
// Base retains its ratios, direction, keyboard input and host AxisInput lease.
export const resizableRoot = definePrototype({
  name: 'duostrap-resizable-root',
  setup(def) {
    asResizableRoot();
    def.rule({
      when: () => true,
      style: tw(
        'h-full w-full min-w-0 min-h-0 max-w-full font-sans text-foreground text-[14px] leading-[20px]'
      ),
    });
    return (r) => r.slot();
  },
}) as unknown as Prototype<ResizableRootProps, ResizableRootExposes>;
export { resizableRoot as duostrapResizableRoot };

export const resizablePanel = definePrototype({
  name: 'duostrap-resizable-panel',
  setup(def) {
    asResizablePanel();
    def.rule({
      when: () => true,
      style: tw('min-w-0 min-h-0 overflow-hidden text-inherit'),
    });
    return (r) => r.slot();
  },
}) as unknown as Prototype<ResizablePanelProps, ResizablePanelExposes>;
export { resizablePanel as duostrapResizablePanel };

export const resizableHandle = definePrototype({
  name: 'duostrap-resizable-handle',
  setup(def) {
    const inherited = asResizableHandle();
    const state = inherited.stateHandles!;
    useResizableHandlePaint({
      orientation: state.orientation,
      disabled: state.disabled,
      focusVisible: state.focusVisible,
    });
    const group = def.context.consume(
      RESIZABLE_CONTEXT as ContextKey<{ orientation: 'horizontal' | 'vertical' }>
    );
    const axis = def.derive('axis', (read) => read.get(group).orientation);
    const { withHandle } = def.props.define({
      withHandle: { type: 'boolean', default: false, empty: 'fallback' },
    });
    return (r) => {
      const vertical = r.get(axis) === 'vertical';
      const hitArea = r.el('span', {
        style: vertical
          ? tw('absolute block left-0 top-1/2 -translate-y-1/2 w-full h-4 z-10 select-none')
          : tw('absolute block top-0 left-1/2 -translate-x-1/2 h-full w-4 z-10 select-none'),
      });
      if (!r.get(withHandle)) return r.el('div', {}, [hitArea, r.slot()]);
      return r.el('div', {}, [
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
          [
            r.el('span', { style: tw('block size-2.5') }, [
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
              ),
            ]),
          ]
        ),
        r.slot(),
      ]);
    };
  },
}) as unknown as Prototype<DuostrapResizableHandleProps, ResizableHandleExposes>;
export { resizableHandle as duostrapResizableHandle };
