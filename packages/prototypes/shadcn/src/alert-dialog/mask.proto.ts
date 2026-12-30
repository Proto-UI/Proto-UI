import { definePrototype, tw, type Prototype } from '@proto.ui/core/authoring';
import {
  asAlertDialogMask,
  type AlertDialogMaskExposes,
} from '@proto.ui/prototypes-base/alert-dialog';
import type { AlertDialogMaskProps } from './types';
import { setupOverlayMask } from '../dialog/style';
import { useAuthoringCompat } from '../dialog/authoring-compat';

const alertDialogMask = definePrototype({
  name: 'shadcn-alert-dialog-mask',
  setup(def) {
    const behavior = asAlertDialogMask();
    useAuthoringCompat((raw) => {
      const style = setupOverlayMask(raw);
      raw.feedback.style.use(tw('z-40'));
      const { open } = behavior.stateHandles;
      raw.rule({
        when: (w) => w.not(w.state(style).eq('new-york-v4')),
        intent: (i) => i.feedback.style.use(tw('duration-100')),
      });
      raw.rule({
        when: (w) => w.state(open).eq(true),
        intent: (i) => i.feedback.style.use(tw('animate-in fade-in-0')),
      });
      raw.rule({
        when: (w) => w.state(open).eq(false),
        intent: (i) => i.feedback.style.use(tw('animate-out fade-out-0')),
      });
      behavior.asTransition.configure({ enterDuration: 150, leaveDuration: 150 });
    });
    return (r) => r.el('div', {}, [r.slot()]);
  },
}) as Prototype<AlertDialogMaskProps, AlertDialogMaskExposes>;

export default alertDialogMask;
