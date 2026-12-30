import { definePrototype, tw } from '@proto.ui/core/authoring';
import { asAlertDialogRoot } from '@proto.ui/prototypes-base/alert-dialog';

export default definePrototype({
  name: 'brutalist-alert-dialog-root',
  setup(def) {
    asAlertDialogRoot();
    def.rule({ when: () => true, style: tw('relative inline-flex min-w-0') });
    return (r) => r.slot();
  },
});
