import { definePrototype, type Prototype, tw } from '@proto.ui/core/authoring';
import { asContextMenuRoot } from '@proto.ui/prototypes-base/context-menu/root/proto';
import type {
  ContextMenuRootProps,
  ContextMenuRootExposes,
} from '@proto.ui/prototypes-base/context-menu';

const contextMenuRoot = definePrototype({
  name: 'liquid-glass-context-menu-root',
  setup(def) {
    asContextMenuRoot();
    def.rule({ when: () => true, style: tw('relative flex min-w-0 flex-wrap items-center gap-1') });
    return (r) => r.el('div', {}, [r.slot()]);
  },
});

export default contextMenuRoot as Prototype<ContextMenuRootProps, ContextMenuRootExposes>;
