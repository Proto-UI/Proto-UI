import { definePrototype, type Prototype } from '@proto.ui/core/authoring';
import { asMenubarRoot } from '@proto.ui/prototypes-base/menubar';
import type { MenubarRootProps, MenubarRootExposes } from './types';
import { setupMenubarRootPaint } from './visual';
import { useAuthoringCompat } from '../dialog/authoring-compat';
import { setupShadcnStyleScope04 } from '../style-scope/authoring';

const menubarRoot = definePrototype({
  name: 'shadcn-menubar-root',
  setup(def) {
    asMenubarRoot();
    setupShadcnStyleScope04(def);
    useAuthoringCompat((raw) => {
      setupMenubarRootPaint(raw);
    });
    return (r) => r.el('div', {}, [r.slot()]);
  },
}) as Prototype<MenubarRootProps, MenubarRootExposes>;
menubarRoot.modules = asMenubarRoot.modules;

export default menubarRoot;
