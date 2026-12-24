import { definePrototype, tw } from '@proto.ui/core/authoring';
import { asSelectSeparator } from '@proto.ui/prototypes-base/select/separator/proto';

// Decorative hidden part; the caller must commit an empty view per Base policy.
const selectSeparator = definePrototype({
  name: 'liquid-glass-select-separator',
  setup(def) {
    asSelectSeparator();
    def.rule({
      when: () => true,
      style: tw('mx-2 my-1 h-px bg-border'),
    });
    return () => null;
  },
});

export default selectSeparator;
