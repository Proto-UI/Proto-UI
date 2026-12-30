import type {
  ResizableRootProps,
  ResizableRootExposes,
  ResizablePanelProps,
  ResizablePanelExposes,
  ResizableHandleProps,
  ResizableHandleExposes,
} from '@proto.ui/prototypes-base/resizable';
import { definePrototype, tw, type ContextKey } from '@proto.ui/core/authoring';
import { baseState, type Prototype } from '../transition/base-bridge';
import {
  asResizableRoot,
  asResizablePanel,
  asResizableHandle,
  RESIZABLE_CONTEXT,
} from '@proto.ui/prototypes-base/resizable';
import { BRUTALIST_FOCUS_TOKENS } from '../style';
export type * from '@proto.ui/prototypes-base/resizable';

export type BrutalistResizableRootProps = ResizableRootProps & {
  /** Top-level default carries the outer 5px frame and hard 4px shadow; nested groups stay borderless. */
  variant?: 'default' | 'nested';
};
export type BrutalistResizablePanelProps = ResizablePanelProps;
export type BrutalistResizableHandleProps = ResizableHandleProps & {
  /** Optional Neobrutalist grip badge inside the single handle owner. */
  withHandle?: boolean;
};

export const resizableRoot = definePrototype({
  name: 'brutalist-resizable-root',
  setup(def) {
    asResizableRoot();
    const { variant } = def.props.define({
      variant: {
        type: 'enum',
        options: ['default', 'nested'] as const,
        default: 'default',
        empty: 'fallback',
      },
    });
    def.rule({
      when: () => true,
      style: tw(
        'h-full w-full min-w-0 min-h-0 max-w-full overflow-hidden text-foreground font-sans font-medium'
      ),
    });
    def.rule({
      when: (w) => w.get(variant) === 'default',
      style: tw(
        'rounded-base border-2 border-black bg-secondary-background shadow-[4px_4px_0_0_#000]'
      ),
    });
    return (r) => r.slot();
  },
}) as Prototype<BrutalistResizableRootProps, ResizableRootExposes>;
export { resizableRoot as brutalistResizableRoot };

export const resizablePanel = definePrototype({
  name: 'brutalist-resizable-panel',
  setup(def) {
    asResizablePanel();
    // Padding belongs to panel content so a collapsed panel can reach zero extent.
    def.rule({
      when: () => true,
      style: tw('min-w-0 min-h-0 max-w-full overflow-hidden text-foreground font-sans font-medium'),
    });
    return (r) => r.slot();
  },
}) as Prototype<BrutalistResizablePanelProps, ResizablePanelExposes>;
export { resizablePanel as brutalistResizablePanel };

export const resizableHandle = definePrototype({
  name: 'brutalist-resizable-handle',
  setup(def) {
    const state = asResizableHandle().stateHandles!;
    const focusVisible = baseState(def, 'focusVisible', state.focusVisible);
    const disabled = baseState(def, 'disabled', state.disabled);
    // 重挂载时通过当前组同步命中区，分隔线的借用状态会晚于首次渲染更新。
    const group = def.context.consume(
      RESIZABLE_CONTEXT as ContextKey<{ orientation: 'horizontal' | 'vertical' }>
    );
    const axis = def.derive('axis', (read) => read.get(group).orientation);
    const { withHandle } = def.props.define({
      withHandle: { type: 'boolean', default: false, empty: 'fallback' },
    });
    def.rule({
      when: () => true,
      style: tw(
        'relative flex shrink-0 items-center justify-center bg-black text-foreground outline-none select-none touch-none'
      ),
    });
    def.rule({
      when: (w) => w.get(axis) === 'horizontal',
      style: tw('w-0.5 h-full'),
    });
    def.rule({
      when: (w) => w.get(axis) === 'vertical',
      style: tw('h-0.5 w-full'),
    });
    def.rule({
      when: (w) => w.get(axis) === 'horizontal' && !w.get(disabled),
      style: tw('cursor-ew-resize'),
    });
    def.rule({
      when: (w) => w.get(axis) === 'vertical' && !w.get(disabled),
      style: tw('cursor-ns-resize'),
    });
    def.rule({
      when: (w) => w.get(focusVisible),
      style: tw(`z-10 ${BRUTALIST_FOCUS_TOKENS} forced-colors-focus-outline`),
    });
    def.rule({
      when: (w) => w.get(disabled),
      style: tw('opacity-50 cursor-not-allowed'),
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
                  'z-10 flex shrink-0 h-3.5 w-5 items-center justify-center rounded-base border-2 border-black bg-main text-main-foreground select-none'
                )
              : tw(
                  'z-10 flex shrink-0 h-5 w-3.5 items-center justify-center rounded-base border-2 border-black bg-main text-main-foreground select-none'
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
}) as Prototype<BrutalistResizableHandleProps, ResizableHandleExposes>;
export { resizableHandle as brutalistResizableHandle };
