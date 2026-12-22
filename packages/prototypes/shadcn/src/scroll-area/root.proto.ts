import { definePrototype, tw } from '@proto.ui/core/authoring';
import { asScrollAreaRoot } from '@proto.ui/prototypes-base/scroll-area/root/proto';
import { setupShadcnStyleScope04 } from '../style-scope/authoring';

const scrollAreaRoot = definePrototype({
  name: 'shadcn-scroll-area-root',
  setup(def) {
    asScrollAreaRoot();
    setupShadcnStyleScope04(def);
    def.rule({ when: () => true, style: tw('relative overflow-hidden') });
    return (r) => r.el('div', {}, [r.slot()]);
  },
});

export default scrollAreaRoot;
