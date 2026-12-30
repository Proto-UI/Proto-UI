import { definePrototype, tw, type Prototype } from '@proto.ui/core/authoring';
import {
  asAlertDialogRoot,
  type AlertDialogRootExposes,
} from '@proto.ui/prototypes-base/alert-dialog';
import type { AlertDialogRootProps } from './types';
import { setupShadcnStyleScope04 } from '../style-scope/authoring';

const alertDialogRoot = definePrototype({
  name: 'shadcn-alert-dialog-root',
  setup(def) {
    asAlertDialogRoot();
    setupShadcnStyleScope04(def);
    def.rule({ when: () => true, style: tw('relative inline-flex min-w-0') });
    return (r) => r.el('div', {}, [r.slot()]);
  },
}) as Prototype<AlertDialogRootProps, AlertDialogRootExposes>;

export default alertDialogRoot;
