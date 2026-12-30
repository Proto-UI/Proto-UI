import { definePrototype, type Prototype, tw } from '@proto.ui/core/authoring';
import type { DrawerHandleProps, DrawerHandleExposes } from '@proto.ui/prototypes-base/drawer';
import { asHeldSheetPart } from '../held-panel.proto';
import { useSheetHandle } from './presentation';

const drawerHandle = definePrototype({
  name: 'liquid-glass-drawer-handle',
  setup(def) {
    useSheetHandle();
    asHeldSheetPart();
    def.rule({ when: () => true, style: tw('bg-foreground/25') });
    return (r) => r.el('div', {}, [r.slot()]);
  },
});

export default drawerHandle as Prototype<DrawerHandleProps, DrawerHandleExposes>;
