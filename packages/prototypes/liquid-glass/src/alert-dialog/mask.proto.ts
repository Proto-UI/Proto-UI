import { definePrototype, type ContextKey, type Prototype, tw } from '@proto.ui/core/authoring';
import {
  ALERT_DIALOG_CONTEXT,
  asAlertDialogMask,
  type AlertDialogMaskProps,
  type AlertDialogMaskExposes,
} from '@proto.ui/prototypes-base/alert-dialog';

const alertDialogMask = definePrototype({
  name: 'liquid-glass-alert-dialog-mask',
  setup(def) {
    const behavior = asAlertDialogMask();
    behavior.asTransition.configure({ enterDuration: 200, leaveDuration: 150 });
    // Base 在公共入口把同一把命令上下文键标注成了 Core ContextKey。
    const owner = def.context.consumeOptional(
      ALERT_DIALOG_CONTEXT as unknown as ContextKey<{ open: boolean }>
    );
    const open = def.derive('maskOpen', (read) => {
      const dialog = read.get(owner);
      return dialog.kind === 'some' && dialog.value.open;
    });
    const motion = def.meta.preference('preference.reducedMotion');
    def.rule({ when: () => true, style: tw('fixed inset-0 z-40 bg-dim') });
    def.rule({
      when: (read) => read.get(open) && read.get(motion) === 'no-preference',
      style: tw('animate-in fade-in-0 duration-200'),
    });
    def.rule({
      when: (read) => !read.get(open) && read.get(motion) === 'no-preference',
      style: tw('animate-out fade-out-0 duration-150'),
    });
    return (r) => r.el('div', {}, [r.slot()]);
  },
});

export default alertDialogMask as Prototype<AlertDialogMaskProps, AlertDialogMaskExposes>;
