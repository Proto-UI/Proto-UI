import { definePrototype, tw } from '@proto.ui/core/authoring';
import { setupDialogMask } from '@proto.ui/prototypes-base/dialog/overlay/proto';

/** P-BRUTALIST-DIALOG-MASK-ENTRY: the only public Dialog mask entry in this slice. */
const dialogMask = definePrototype({
  name: 'brutalist-dialog-mask',
  setup(def) {
    // P-BRUTALIST-DIALOG-MASK-BASE-INHERITANCE, P-BRUTALIST-DIALOG-MASK-PUBLIC-BOUNDARY,
    // P-BRUTALIST-DIALOG-MASK-TRANSITION
    const { open } = setupDialogMask(def, { enterDuration: 150, leaveDuration: 150 });
    const reducedMotion = def.meta.preference('preference.reducedMotion');
    // P-BRUTALIST-DIALOG-MASK-VISUAL-GRAMMAR: flat, without blur, border or shadow.
    def.rule({ when: () => true, style: tw('fixed inset-0 z-40 bg-overlay') });
    def.rule({
      when: (read) => read.get(open) && read.get(reducedMotion) !== 'reduce',
      style: tw('animate-in fade-in-0'),
    });
    def.rule({
      when: (read) => !read.get(open) && read.get(reducedMotion) !== 'reduce',
      style: tw('animate-out fade-out-0'),
    });
    def.rule({
      when: (read) => read.get(reducedMotion) === 'reduce',
      style: tw('animate-none transition-none'),
    });
    return (r) => r.el('div', {}, [r.slot()]);
  },
});

export default dialogMask;
