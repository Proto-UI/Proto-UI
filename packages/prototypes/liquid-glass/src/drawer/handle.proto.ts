import { definePrototype, tw } from '@proto.ui/core/authoring';
import {
  asDrawerHandle,
  setupDrawerHandlePaint,
} from '@proto.ui/prototypes-base/drawer/handle/proto';
import { asHeldSheetPart } from '../held-panel.proto';

const drawerHandle = definePrototype({
  name: 'liquid-glass-drawer-handle',
  setup(def) {
    const handle = asDrawerHandle();
    asHeldSheetPart();
    setupDrawerHandlePaint(def, handle, { bottom: false });
    def.rule({ when: () => true, style: tw('bg-foreground/25') });
    def.rule({
      when: (read) => read.get(handle.side) === 'bottom',
      style: tw('relative mx-[auto] h-[5px] w-[36px] shrink-0 rounded-full cursor-ns-resize'),
    });
    def.rule({ when: (read) => read.get(handle.focusVisible), style: tw('ring-ring') });
    return (r) => r.el('div', {}, [r.slot()]);
  },
});

export default drawerHandle;
