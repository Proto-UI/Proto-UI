import { definePrototype, tw } from '@proto.ui/core/authoring';
import { setupDialogMask } from '@proto.ui/prototypes-base/dialog/overlay/proto';
import { setupShadcnStyleSelection04 } from '../style-scope/authoring';
import { DIALOG_MASK_PAINT } from './paint';

/** P-SHADCN-DIALOG-MASK-DIRECT-ENTRY; parity is bounded by P-SHADCN-DIALOG-MASK-COMPATIBILITY-SUBSET. */
const dialogMask = definePrototype({
  name: 'shadcn-dialog-mask',
  setup(def) {
    // P-SHADCN-DIALOG-MASK-BASE-INHERITANCE, P-SHADCN-DIALOG-MASK-PUBLIC-BOUNDARY-DEVIATION,
    // P-SHADCN-DIALOG-MASK-TRANSITION
    const { open } = setupDialogMask(def, { enterDuration: 150, leaveDuration: 150 });
    const style = setupShadcnStyleSelection04(def, 'new-york-v4');
    const reducedTransparency = def.meta.preference('preference.reducedTransparency');
    const forcedColors = def.meta.preference('preference.forcedColors');
    const blur = def.meta.preference('styleSupport.backdropBlur4px');
    // Content is z-50. A later portal append must not paint the mask over it.
    // The mask is opaque unless the host can show what is behind it.
    def.rule({ when: () => true, style: tw('fixed inset-0 bg-background z-40') });
    for (let i = 0; i < DIALOG_MASK_PAINT.length; i++) {
      const profile = DIALOG_MASK_PAINT[i]![0];
      const paint = DIALOG_MASK_PAINT[i]![1];
      def.rule({
        when: (read) =>
          read.get(style) === profile &&
          read.get(reducedTransparency) === 'no-preference' &&
          read.get(forcedColors) === 'none' &&
          read.get(blur) === 'supported',
        style: tw(paint),
      });
    }
    def.rule({ when: (read) => read.get(style) !== 'new-york-v4', style: tw('duration-100') });
    def.rule({ when: (read) => read.get(open), style: tw('animate-in fade-in-0') });
    def.rule({ when: (read) => !read.get(open), style: tw('animate-out fade-out-0') });
    return (r) => r.el('div', {}, [r.slot()]);
  },
});

export default dialogMask;
