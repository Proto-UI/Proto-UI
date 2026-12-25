import { definePrototype, tw } from '@proto.ui/core/authoring';
import { asHoverCardRoot } from '@proto.ui/prototypes-base/hover-card/root/proto';

const hoverCardRoot = definePrototype({
  name: 'liquid-glass-hover-card-root',
  setup(def) {
    const behavior = asHoverCardRoot();
    def.rule({ when: () => true, style: tw('relative inline-flex items-start min-w-0') });
    return (r) => r.el('div', {}, [r.slot()]);
  },
});

export default hoverCardRoot;
