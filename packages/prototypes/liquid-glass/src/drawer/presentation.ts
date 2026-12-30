import { defineHook, tw, type PresencePresentationDeclaration } from '@proto.ui/core';
import {
  asDrawerHandle,
  useDrawerHandleEdgeStyle,
  type asDrawerContent,
  type DrawerHandleExposes,
  type DrawerHandleProps,
} from '@proto.ui/prototypes-base/drawer';

// Mask 必须沿用 Base Transition 的完成回执，不能再声明一个 view.presence。
export const useSheetPresence = defineHook<{}, {}, {}, PresencePresentationDeclaration>({
  name: 'liquid-glass-sheet-presence',
  setup(def, presentation) {
    def.feedback.style.presence(presentation);
  },
});

export const useSheetMotion = defineHook<{}, {}, {}, ReturnType<typeof asDrawerContent>>({
  name: 'liquid-glass-sheet-motion',
  setup(def, { acceptedSide, stateHandles, asTransition }) {
    const side = def.state.string('drawerMotionSide', '');
    acceptedSide.observe((value) => side.set(value ?? '', 'reason: accepted drawer side'));
    def.lifecycle.onCreated(() => side.set(acceptedSide.read() ?? ''));
    for (const [value, edge] of [
      ['bottom', tw('slide-in-from-bottom pt-[5px]')],
      ['top', tw('slide-in-from-top pt-4')],
      ['left', tw('slide-in-from-left pt-4')],
      ['right', tw('slide-in-from-right pt-4')],
    ] as const) {
      def.rule({
        when: (w) => w.state(side).eq(value),
        intent: (i) => i.feedback.style.use(edge),
      });
    }
    // Base 负责松手吸附和中途接管。这里只在进出场时移动锚点，拖动直接跟手。
    def.rule({
      when: (w) => w.state(stateHandles.dragging).eq(true),
      intent: (i) => i.feedback.style.use(tw('transition-none')),
    });
    for (const [phase, motion] of [
      ['entering', tw('animate-slide-in transition-none')],
      ['leaving', tw('animate-slide-out transition-none')],
    ] as const) {
      def.rule({
        when: (w) =>
          w.all(
            w.state(asTransition.transitionState).eq(phase),
            w.state(stateHandles.dragging).eq(false),
            w.meta('preference.reducedMotion').eq('no-preference')
          ),
        intent: (i) =>
          i.feedback.style.use(motion, tw('duration-500 ease-[cubic-bezier(0.326,0.677,0.114,1)]')),
      });
    }
  },
});

export const useSheetHandle = defineHook<DrawerHandleProps, DrawerHandleExposes>({
  name: 'liquid-glass-sheet-handle',
  setup(def) {
    // 让样式提取器从规则直接追溯到 Base 暴露的 side。
    const behavior = asDrawerHandle();
    const side = behavior.getState!('side')!;
    const focusVisible = behavior.getState!('focusVisible')!;
    useDrawerHandleEdgeStyle(def, { bottom: false });
    def.rule({
      when: (w) => w.state(side).eq('bottom'),
      intent: (i) =>
        i.feedback.style.use(
          tw('relative mx-[auto] h-[5px] w-[36px] shrink-0 rounded-full cursor-ns-resize')
        ),
    });
    def.rule({
      when: (w) => w.state(focusVisible).eq(true),
      intent: (i) => i.feedback.style.use(tw('ring-ring')),
    });
  },
});
