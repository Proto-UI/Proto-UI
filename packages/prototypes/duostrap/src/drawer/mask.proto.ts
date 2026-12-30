import { definePrototype, tw, type Prototype } from '@proto.ui/core/authoring';
import {
  asDrawerMask,
  type DrawerMaskProps,
  type DrawerMaskExposes,
} from '@proto.ui/prototypes-base/drawer';
import { useModalPresence } from '../dialog/presence';

export default definePrototype({
  name: 'duostrap-drawer-mask',
  setup(def) {
    const behavior = asDrawerMask();
    def.rule({
      when: () => true,
      style: tw('fixed inset-0 bg-black/80'),
    });
    behavior.asTransition.configure({
      enterDuration: 150,
      leaveDuration: 150,
      completion: { kind: 'presentation', timeoutMs: 400 },
    });
    useModalPresence({
      owner: behavior.asTransition.presentationOwner,
      closed: { opacity: 0 },
      entered: { opacity: 1 },
      easing: [0, 0, 1, 1],
    });
    return (r) => r.el('div', {}, [r.slot()]);
  },
}) as Prototype<DrawerMaskProps, DrawerMaskExposes>;
