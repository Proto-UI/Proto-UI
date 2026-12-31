import { definePrototype, tw } from '@proto.ui/core/authoring';
import { setupDialogMask } from '@proto.ui/prototypes-base/dialog/overlay/proto';

const dialogMask = definePrototype({
  name: 'liquid-glass-dialog-mask',
  setup(def) {
    const { open } = setupDialogMask(def, { enterDuration: 150, leaveDuration: 150 });
    const reducedMotion = def.meta.preference('preference.reducedMotion');
    def.rule({
      when: () => true,
      style: tw('fixed inset-0 z-40 bg-dim transition-opacity duration-150'),
    });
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
      style: tw('transition-none'),
    });
    return (r) => r.el('div', {}, [r.slot()]);
  },
});

export default dialogMask;
