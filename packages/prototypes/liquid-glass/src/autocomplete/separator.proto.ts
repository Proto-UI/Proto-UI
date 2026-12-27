import { definePrototype, tw } from '@proto.ui/core/authoring';
import { asAutocompleteSeparator } from '@proto.ui/prototypes-base/autocomplete/separator/proto';

export default definePrototype({
  name: 'liquid-glass-autocomplete-separator',
  setup(def) {
    asAutocompleteSeparator();
    def.rule({
      when: () => true,
      style: tw('mx-2 my-1 h-px bg-border'),
    });
    return () => null;
  },
});
