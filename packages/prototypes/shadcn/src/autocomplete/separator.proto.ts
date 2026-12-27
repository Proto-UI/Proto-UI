import { definePrototype, tw } from '@proto.ui/core/authoring';
import { asAutocompleteSeparator } from '@proto.ui/prototypes-base/autocomplete/separator/proto';
import { setupShadcnStyleSelection04 } from '../style-scope/authoring';

export default definePrototype({
  name: 'shadcn-autocomplete-separator',
  setup(def) {
    asAutocompleteSeparator();
    setupShadcnStyleSelection04(def, 'new-york-v4');
    def.rule({
      when: () => true,
      style: tw('-mx-1 my-1 h-px bg-border'),
    });
    return () => null;
  },
});
