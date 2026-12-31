import { definePrototype, tw } from '@proto.ui/core/authoring';
import { setupAlertDialogMask } from '@proto.ui/prototypes-base/alert-dialog/overlay/proto';

const alertDialogMask = definePrototype({
  name: 'brutalist-alert-dialog-mask',
  setup(def) {
    const { open } = setupAlertDialogMask(def, { enterDuration: 150, leaveDuration: 150 });
    const reducedMotion = def.meta.preference('preference.reducedMotion');
    def.rule({
      when: () => true,
      style: tw('fixed inset-0 z-40 bg-overlay'),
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
      style: tw('animate-none transition-none'),
    });
    return (r) => r.el('div', {}, [r.slot()]);
  },
});

export default alertDialogMask;
