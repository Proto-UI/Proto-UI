import { definePrototype, tw } from '@proto.ui/core/authoring';
import { asDrawerAcceptedSide } from '@proto.ui/prototypes-base/drawer/accepted-side/proto';
import { asDrawerHeader } from '@proto.ui/prototypes-base/drawer/header/proto';
import { setupShadcnStyleSelection04 } from '../style-scope/authoring';
import { SHADCN_STYLE_IDS } from '../style-scope/ids';
import { DRAWER_HEADER } from './recipes';

const drawerHeader = definePrototype({
  name: 'shadcn-drawer-header',
  setup(def) {
    asDrawerHeader();
    const { side } = asDrawerAcceptedSide();
    def.rule({ when: () => true, style: tw('flex flex-col') });
    const style = setupShadcnStyleSelection04(def, 'new-york-v4');
    for (let i = 0; i < SHADCN_STYLE_IDS.length; i++) {
      const profile = SHADCN_STYLE_IDS[i]!;
      def.rule({ when: (read) => read.get(style) === profile, style: DRAWER_HEADER[profile] });
    }
    def.rule({
      when: (read) => read.get(side) === 'top' || read.get(side) === 'bottom',
      style: tw('text-center'),
    });
    def.rule({
      when: (read) => read.get(side) === 'left' || read.get(side) === 'right',
      style: tw('text-start'),
    });
    return (r) => r.el('div', {}, [r.slot()]);
  },
});

export default drawerHeader;
