import { definePrototype, tw } from '@proto.ui/core/authoring';
import { asHoverCardRoot } from '@proto.ui/prototypes-base/hover-card/root/proto';

const hoverCardRoot = definePrototype({
  name: 'brutalist-hover-card-root',
  setup(def) {
    // P-BRUTALIST-HOVER-CARD-BASE-INHERITANCE
    asHoverCardRoot();
    // P-BRUTALIST-HOVER-CARD-VISUAL-GRAMMAR
    def.rule({ when: () => true, style: tw('relative inline-flex items-start') });
    return (r) => r.el('div', {}, [r.slot()]);
  },
});

/** P-BRUTALIST-HOVER-CARD-ENTRY */
export default hoverCardRoot;
