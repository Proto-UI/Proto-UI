import { definePrototype, tw } from '@proto.ui/core/authoring';
import { setupAlertDialogMask } from '@proto.ui/prototypes-base/alert-dialog/overlay/proto';

const alertDialogMask = definePrototype({
  name: 'liquid-glass-alert-dialog-mask',
  setup(def) {
    const { open } = setupAlertDialogMask(def, { enterDuration: 200, leaveDuration: 150 });
    const reducedMotion = def.meta.preference('preference.reducedMotion');
    def.rule({
      when: () => true,
      style: tw('fixed inset-0 z-40 bg-dim'),
    });
    def.rule({
      when: (read) => read.get(open) && read.get(reducedMotion) === 'no-preference',
      style: tw('animate-in fade-in-0 duration-200'),
    });
    def.rule({
      when: (read) => !read.get(open) && read.get(reducedMotion) === 'no-preference',
      style: tw('animate-out fade-out-0 duration-150'),
    });
    return (r) => r.el('div', {}, [r.slot()]);
  },
});

export default alertDialogMask;
