import { definePrototype, type Prototype, tw } from '@proto.ui/core/authoring';
import {
  asDrawerHandle,
  type DrawerHandleProps,
  type DrawerHandleExposes,
} from '@proto.ui/prototypes-base/drawer';
import { asHeldSheetPart } from '../held-panel.proto';
import { useSheetHandle } from './presentation';

const drawerHandle = definePrototype({
  name: 'liquid-glass-drawer-handle',
  setup(def) {
    const behavior = asDrawerHandle();
    asHeldSheetPart();
    useSheetHandle(behavior);
    def.rule({ when: () => true, style: tw('bg-foreground/25') });
    return (r) => r.el('div', {}, [r.slot()]);
  },
});

export default drawerHandle as Prototype<DrawerHandleProps, DrawerHandleExposes>;
