import { definePrototype, type Prototype } from '@proto.ui/core/authoring';
import { setupContextMenuContent } from '@proto.ui/prototypes-base/context-menu/content/proto';
import { paintMenuPanel04 } from '../dropdown/menu-panel-authoring';
import type { ContextMenuContentProps, ContextMenuContentExposes } from './types';

const content = definePrototype({
  name: 'shadcn-context-menu-content',
  setup(def) {
    const { open, side } = setupContextMenuContent(def, {
      appear: false,
      enterDuration: 0,
      leaveDuration: 100,
    });
    paintMenuPanel04(def, 'context-menu', open, side);
    return (r) => r.el('div', {}, [r.slot()]);
  },
}) as Prototype<ContextMenuContentProps, ContextMenuContentExposes>;
export default content;
