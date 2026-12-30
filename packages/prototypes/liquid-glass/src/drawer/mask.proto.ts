import { definePrototype, type Prototype, tw } from '@proto.ui/core/authoring';
import {
  asDrawerMask,
  type DrawerMaskProps,
  type DrawerMaskExposes,
} from '@proto.ui/prototypes-base/drawer';
import { sheetEasing, sheetTiming } from './motion';
import { useSheetPresence } from './presentation';

const drawerMask = definePrototype({
  name: 'liquid-glass-drawer-mask',
  setup(def) {
    const behavior = asDrawerMask();
    def.rule({ when: () => true, style: tw('fixed inset-0 bg-dim') });
    behavior.asTransition.configure({
      ...sheetTiming,
      completion: { kind: 'presentation', timeoutMs: 1000 },
    });
    useSheetPresence({
      owner: behavior.asTransition.presentationOwner,
      closed: { opacity: 0 },
      entered: { opacity: 1 },
      easing: sheetEasing,
    });
    return (r) => r.el('div', {}, [r.slot()]);
  },
});

export default drawerMask as Prototype<DrawerMaskProps, DrawerMaskExposes>;
