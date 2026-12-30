import { definePrototype, type Prototype } from '@proto.ui/core/authoring';
import { asContextMenuRoot } from '@proto.ui/prototypes-base/context-menu';
import type { ContextMenuRootProps, ContextMenuRootExposes } from './types';
import { setupShadcnStyleScope04 } from '../style-scope/authoring';

const contextMenuRoot = definePrototype({
  name: 'shadcn-context-menu-root',
  setup(def) {
    asContextMenuRoot();
    setupShadcnStyleScope04(def);
    return (r) => r.el('div', {}, [r.slot()]);
  },
}) as Prototype<ContextMenuRootProps, ContextMenuRootExposes>;
contextMenuRoot.modules = asContextMenuRoot.modules;

export default contextMenuRoot;
