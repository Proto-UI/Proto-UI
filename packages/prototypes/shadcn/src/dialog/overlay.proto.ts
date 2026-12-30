import { definePrototype, tw, type Prototype } from '@proto.ui/core/authoring';
import { asDialogMask } from '@proto.ui/prototypes-base/dialog';
import type { ShadcnDialogMaskExposes, ShadcnDialogMaskProps } from './types';
import { setupOverlayMask } from './style';
import { useAuthoringCompat } from './authoring-compat';

const dialogMask = definePrototype({
  name: 'shadcn-dialog-mask',
  setup(def) {
    // P-SHADCN-DIALOG-MASK-BASE-INHERITANCE,
    // P-SHADCN-DIALOG-MASK-PUBLIC-BOUNDARY-DEVIATION
    const dialog = asDialogMask();
    // P-SHADCN-DIALOG-MASK-TRANSITION
    dialog.asTransition.configure({ enterDuration: 150, leaveDuration: 150 });
    useAuthoringCompat((raw) => {
      const dialogState = dialog.stateHandles;
      const { open } = dialogState;
      const style = setupOverlayMask(raw, { opaqueFallback: true });
      // Content is z-50. A later portal append must not paint the mask over it.
      raw.feedback.style.use(tw('z-40'));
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
    });
    return (r) => r.el('div', {}, [r.slot()]);
  },
}) as Prototype<ShadcnDialogMaskProps, ShadcnDialogMaskExposes>;

/** P-SHADCN-DIALOG-MASK-DIRECT-ENTRY; parity is bounded by P-SHADCN-DIALOG-MASK-COMPATIBILITY-SUBSET. */

export default dialogMask;
