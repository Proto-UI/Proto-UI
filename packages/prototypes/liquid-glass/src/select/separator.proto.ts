import { definePrototype, tw } from '@proto.ui/core/authoring';
import { asSelectSeparator } from '@proto.ui/prototypes-base/select/separator/proto';
import { MENU_SEPARATOR } from '../overlay-surface';

// Decorative hidden part; the caller must commit an empty view per Base policy.
const selectSeparator = definePrototype({
  name: 'liquid-glass-select-separator',
  setup(def) {
    asSelectSeparator();
    def.rule({
      when: () => true,
      style: tw(MENU_SEPARATOR),
    });
    return () => null;
  },
});

export default selectSeparator;
