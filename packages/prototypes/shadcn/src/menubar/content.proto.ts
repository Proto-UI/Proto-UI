import { definePrototype, type Prototype } from '@proto.ui/core/authoring';
import { asMenubarContent } from '@proto.ui/prototypes-base/menubar';
import type { MenubarContentProps, MenubarContentExposes } from './types';
import { setupMenuSurface, setupMenuOpenPaint } from '../dropdown/visual';
import { useAuthoringCompat } from '../dialog/authoring-compat';

const menubarContent = definePrototype({
  name: 'shadcn-menubar-content',
  setup(def) {
    const behavior = asMenubarContent();
    useAuthoringCompat((raw) => {
      setupMenuSurface(raw, 'menubar');
      setupMenuOpenPaint(raw, behavior.getState!('open')!, false);
    });
    return (r) => r.el('div', {}, [r.slot()]);
  },
}) as unknown as Prototype<MenubarContentProps, MenubarContentExposes>;
menubarContent.modules = asMenubarContent.modules;

export default menubarContent;
