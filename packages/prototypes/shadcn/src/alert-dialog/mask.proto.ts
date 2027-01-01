import { definePrototype, tw } from '@proto.ui/core/authoring';
import { setupAlertDialogMask } from '@proto.ui/prototypes-base/alert-dialog/overlay/proto';
import { setupOverlayMaskPaint } from '../dialog/paint';

const alertDialogMask = definePrototype({
  name: 'shadcn-alert-dialog-mask',
  setup(def) {
    const { open } = setupAlertDialogMask(def, { enterDuration: 150, leaveDuration: 150 });
    const style = setupOverlayMaskPaint(def);
    def.rule({
      when: () => true,
      style: tw('fixed inset-0 z-40'),
    });
    def.rule({
      when: (read) => read.get(style) !== 'new-york-v4',
      style: tw('duration-100'),
    });
    def.rule({
      when: (read) => read.get(open),
      style: tw('animate-in fade-in-0'),
    });
    def.rule({
      when: (read) => !read.get(open),
      style: tw('animate-out fade-out-0'),
    });
    return (r) => r.el('div', {}, [r.slot()]);
  },
});

export default alertDialogMask;
