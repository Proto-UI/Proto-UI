import { definePrototype, type Prototype, tw } from '@proto.ui/core/authoring';
import {
  asDialogMask,
  type DialogMaskProps,
  type DialogMaskExposes,
} from '@proto.ui/prototypes-base/dialog';
import { DIALOG_CONTEXT } from '@proto.ui/prototypes-base/dialog/authoring';

const dialogMask = definePrototype({
  name: 'liquid-glass-dialog-mask',
  setup(def) {
    const behavior = asDialogMask();
    behavior.asTransition.configure({ enterDuration: 150, leaveDuration: 150 });
    const owner = def.context.consumeOptional(DIALOG_CONTEXT);
    const open = def.derive('maskOpen', (read) => {
      const dialog = read.get(owner);
      return dialog.kind === 'some' && dialog.value.open;
    });
    const motion = def.meta.preference('preference.reducedMotion');
    def.rule({
      when: () => true,
      style: tw('fixed inset-0 z-40 bg-dim transition-opacity duration-150'),
    });
    def.rule({
      when: (read) => read.get(open) && read.get(motion) !== 'reduce',
      style: tw('animate-in fade-in-0'),
    });
    def.rule({
      when: (read) => !read.get(open) && read.get(motion) !== 'reduce',
      style: tw('animate-out fade-out-0'),
    });
    def.rule({ when: (read) => read.get(motion) === 'reduce', style: tw('transition-none') });
    return (r) => r.el('div', {}, [r.slot()]);
  },
});

export default dialogMask as Prototype<DialogMaskProps, DialogMaskExposes>;
