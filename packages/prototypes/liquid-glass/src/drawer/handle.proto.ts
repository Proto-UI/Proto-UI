import { definePrototype, tw } from '@proto.ui/core';
import {
  asDrawerHandle,
  useDrawerHandleEdgeStyle,
  type DrawerHandleProps,
  type DrawerHandleExposes,
} from '@proto.ui/prototypes-base/drawer';
import { asHeldSheetPart } from '../held-panel.proto';

export default definePrototype<DrawerHandleProps, DrawerHandleExposes>({
  name: 'liquid-glass-drawer-handle',
  setup(def) {
    const behavior = asDrawerHandle();
    asHeldSheetPart();
    const side = behavior.getState!('side')!;
    const focusVisible = behavior.getState!('focusVisible')!;
    useDrawerHandleEdgeStyle(def, { bottom: false });
    def.feedback.style.use(tw('bg-foreground/25'));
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
