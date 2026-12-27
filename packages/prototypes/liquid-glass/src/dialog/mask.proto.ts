import { definePrototype, tw } from '@proto.ui/core';
import {
  asDialogMask,
  type DialogMaskProps,
  type DialogMaskExposes,
} from '@proto.ui/prototypes-base/dialog';

export default definePrototype<DialogMaskProps, DialogMaskExposes>({
  rootSurface: {
    resolution: { kind: 'host' },
    layout: {
      kind: 'explicit',
      targets: {
        react: 'block',
        vue3: 'block',
        vue2: 'block',
        'web-components': 'block',
        gpui: 'box',
        flutter: 'box',
      },
    },
  },
  name: 'liquid-glass-dialog-mask',
  setup(def) {
    const behavior = asDialogMask();
    def.feedback.style.use(tw('fixed inset-0 z-40 bg-dim transition-opacity duration-150'));
    behavior.asTransition.configure({ enterDuration: 150, leaveDuration: 150 });
    def.rule({
      when: (w) =>
        w.all(
          w.state(behavior.stateHandles.open).eq(true),
          w.not(w.meta('preference.reducedMotion').eq('reduce'))
        ),
      intent: (i) => i.feedback.style.use(tw('animate-in fade-in-0')),
    });
    def.rule({
      when: (w) =>
        w.all(
          w.state(behavior.stateHandles.open).eq(false),
          w.not(w.meta('preference.reducedMotion').eq('reduce'))
        ),
      intent: (i) => i.feedback.style.use(tw('animate-out fade-out-0')),
    });
    def.rule({
      when: (w) => w.meta('preference.reducedMotion').eq('reduce'),
      intent: (i) => i.feedback.style.use(tw('transition-none')),
    });
  },
});
