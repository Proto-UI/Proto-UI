import { defineHook, tw, type AsHookResult, type StyleHandle } from '@proto.ui/core';
import {
  useDrawerHandleEdgeStyle,
  type DrawerHandleAsHookContract,
  type DrawerContentHandles,
  type DrawerContentProps,
  type DrawerContentExposes,
  type DrawerHandleProps,
  type DrawerHandleExposes,
} from '@proto.ui/prototypes-base/drawer';

// Base 对接受的方向和边缘位置仍使用 Core State。圆角与位移必须读取同一个方向。
export const useDrawerMotion = defineHook<
  DrawerContentProps,
  DrawerContentExposes,
  {},
  DrawerContentHandles
>({
  name: 'useDuostrapDrawerMotion',
  setup(def, behavior) {
    const side = def.state.string('drawerMotionSide', '');
    behavior.acceptedSide.observe((value) =>
      side.set(value ?? '', 'reason: accepted duostrap drawer side')
    );
    def.lifecycle.onCreated(() => side.set(behavior.acceptedSide.read() ?? ''));
    const roundEdge = (value: 'bottom' | 'top' | 'left' | 'right', radius: StyleHandle) => {
      def.rule({
        when: (w) => w.state(side).eq(value),
        intent: (i) => i.feedback.style.use(radius),
      });
    };
    roundEdge('bottom', tw('rounded-t-[6px]'));
    roundEdge('top', tw('rounded-b-[6px]'));
    roundEdge('left', tw('rounded-r-[6px]'));
    roundEdge('right', tw('rounded-l-[6px]'));
    const zero = { px: 0, rootText: 0, ownBox: 0 };
    const positive = { px: 0, rootText: 0, ownBox: 1 };
    const negative = { px: 0, rootText: 0, ownBox: -1 };
    def.feedback.style.presence({
      owner: behavior.asTransition.presentationOwner,
      closed: {
        translate: {
          source: side,
          cases: {
            top: [zero, negative],
            bottom: [zero, positive],
            left: [negative, zero],
            right: [positive, zero],
          },
        },
      },
      entered: { translate: [zero, zero] },
      easing: [0.25, 0.1, 0.25, 1],
    });
  },
});

export const useDrawerEdge = defineHook<
  DrawerHandleProps,
  DrawerHandleExposes,
  {},
  AsHookResult<DrawerHandleProps, DrawerHandleAsHookContract>
>({
  name: 'useDuostrapDrawerEdge',
  setup(def, behavior) {
    const focusVisible = behavior.getState!('focusVisible')!;
    useDrawerHandleEdgeStyle(def);
    def.rule({
      when: (w) => w.state(focusVisible).eq(true),
      intent: (i) => i.feedback.style.use(tw('ring-ring')),
    });
  },
});
