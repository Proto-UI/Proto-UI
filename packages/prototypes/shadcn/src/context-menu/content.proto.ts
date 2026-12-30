import { definePrototype, type Prototype } from '@proto.ui/core/authoring';
import { asContextMenuContent } from '@proto.ui/prototypes-base/context-menu';
import type { ContextMenuContentProps, ContextMenuContentExposes } from './types';
import { setupMenuSurface, setupMenuOpenPaint } from '../dropdown/visual';
import { useAuthoringCompat } from '../dialog/authoring-compat';

const contextMenuContent = definePrototype({
  name: 'shadcn-context-menu-content',
  setup(def) {
    const behavior = asContextMenuContent();
    behavior.asTransition.configure({ enterDuration: 0, leaveDuration: 100 });
    useAuthoringCompat((raw) => {
      setupMenuSurface(raw, 'context-menu');
      setupMenuOpenPaint(raw, behavior.stateHandles.open, true);
    });
    return (r) => r.el('div', {}, [r.slot()]);
  },
}) as Prototype<ContextMenuContentProps, ContextMenuContentExposes>;
contextMenuContent.modules = asContextMenuContent.modules;

export default contextMenuContent;
