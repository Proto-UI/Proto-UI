import { definePrototype, tw, type Prototype } from '@proto.ui/core/authoring';
import { asMenubarRoot } from '@proto.ui/prototypes-base/menubar';
import { setupShadcnStyleScope04 } from '../style-scope/authoring';
import { SHADCN_STYLE_IDS } from '../style-scope/ids';
import { PROFILES } from './recipes';
import type { MenubarRootProps, MenubarRootExposes } from './types';

const menubarRoot = definePrototype({
  name: 'shadcn-menubar-root',
  setup(def) {
    asMenubarRoot();
    const scope = setupShadcnStyleScope04(def);
    const style = def.derive('style', (read) =>
      read.get(scope) === 'inherit' ? 'new-york-v4' : read.get(scope)
    );
    def.rule({ when: () => true, style: tw('flex min-w-0 items-center') });
    for (let i = 0; i < SHADCN_STYLE_IDS.length; i++) {
      const id = SHADCN_STYLE_IDS[i]!;
      def.rule({ when: (read) => read.get(style) === id, style: tw(PROFILES[id].root) });
    }
    return (r) => r.slot();
  },
}) as Prototype<MenubarRootProps, MenubarRootExposes>;

export default menubarRoot;
