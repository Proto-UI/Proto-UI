import { mountCheckedStyleSlotControls } from '../../../../components/PrototypePreviewer/checked-style-controls';
import type { DemoSpec } from '../../../../components/PrototypePreviewer/demo-types';
import { createResizableVerticalDemo } from '../../zh-cn/resizable-demo.shared';

const demo = createResizableVerticalDemo('duostrap');
if (demo.root.kind !== 'proto' || demo.root.prototypeId !== 'duostrap-resizable-root')
  throw new Error('The Duostrap vertical example needs its original Resizable Root.');

export default {
  ...demo,
  root: {
    kind: 'box',
    className: 'flex w-full max-w-md flex-col gap-2',
    children: [
      { kind: 'box', ref: 'resizableStyleControls', className: 'empty:hidden', children: [] },
      { ...demo.root, ref: 'resizableStyleRoot' },
    ],
  },
  setup(context) {
    const originalCleanup = demo.setup?.(context);
    const dispose = mountCheckedStyleSlotControls(context, {
      prototypeId: 'duostrap-resizable-root',
      rootRef: 'resizableStyleRoot',
      controlsRef: 'resizableStyleControls',
    });
    return () => {
      dispose?.();
      if (typeof originalCleanup === 'function') originalCleanup();
    };
  },
} satisfies DemoSpec;
