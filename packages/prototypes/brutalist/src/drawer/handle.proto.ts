import { definePrototype, tw } from '@proto.ui/core/authoring';
import {
  asDrawerHandle,
  setupDrawerHandlePaint,
} from '@proto.ui/prototypes-base/drawer/handle/proto';

const drawerHandle = definePrototype({
  name: 'brutalist-drawer-handle',
  setup(def) {
    const handle = asDrawerHandle();
    setupDrawerHandlePaint(def, handle, { bottom: false });
    def.rule({ when: () => true, style: tw('border-2 border-foreground bg-foreground') });
    def.rule({
      when: (read) => read.get(handle.side) === 'bottom',
      style: tw('relative mx-[auto] mt-1 h-2 w-[100px] shrink-0 rounded-full cursor-ns-resize'),
    });
    def.rule({ when: (read) => read.get(handle.focusVisible), style: tw('ring-ring') });
    return (r) => r.el('div', {}, [r.slot()]);
  },
});

export default drawerHandle;
