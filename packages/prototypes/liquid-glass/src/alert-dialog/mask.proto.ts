import { definePrototype, tw } from '@proto.ui/core';
import {
  asAlertDialogMask,
  type AlertDialogMaskProps,
  type AlertDialogMaskExposes,
} from '@proto.ui/prototypes-base/alert-dialog';

export default definePrototype<AlertDialogMaskProps, AlertDialogMaskExposes>({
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
  name: 'liquid-glass-alert-dialog-mask',
  modules: asAlertDialogMask.modules,
  setup(def) {
    const behavior = asAlertDialogMask();
    const { open } = behavior.stateHandles;
    def.feedback.style.use(tw('fixed inset-0 z-40 bg-dim'));
    def.rule({
      when: (w) =>
        w.all(w.state(open).eq(true), w.meta('preference.reducedMotion').eq('no-preference')),
      intent: (i) => i.feedback.style.use(tw('animate-in fade-in-0 duration-200')),
    });
    def.rule({
      when: (w) =>
        w.all(w.state(open).eq(false), w.meta('preference.reducedMotion').eq('no-preference')),
      intent: (i) => i.feedback.style.use(tw('animate-out fade-out-0 duration-150')),
    });
    behavior.asTransition.configure({ enterDuration: 200, leaveDuration: 150 });
  },
});
