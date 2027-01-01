import { definePrototype, tw } from '@proto.ui/core/authoring';
import {
  asDrawerHandle,
  setupDrawerHandlePaint,
} from '@proto.ui/prototypes-base/drawer/handle/proto';

const drawerHandle = definePrototype({
  name: 'duostrap-drawer-handle',
  setup(def) {
    const handle = asDrawerHandle();
    setupDrawerHandlePaint(def, handle, { bottom: true });
    def.rule({ when: () => true, style: tw('border border-border bg-muted shadow-inner') });
    def.rule({ when: (read) => read.get(handle.focusVisible), style: tw('ring-ring') });
    return (r) => r.el('div', {}, [r.slot()]);
  },
});

export default drawerHandle;
