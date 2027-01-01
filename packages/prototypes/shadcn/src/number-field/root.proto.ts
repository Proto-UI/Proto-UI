import { definePrototype, tw } from '@proto.ui/core/authoring';
import { asNumberFieldRoot } from '@proto.ui/prototypes-base/number-field/root/proto';
import { setupShadcnStyleScope04 } from '../style-scope/authoring';

export default definePrototype({
  name: 'shadcn-number-field-root',
  setup(def) {
    asNumberFieldRoot();
    // Proto composition layout has no claimed upstream NumberField equivalent.
    setupShadcnStyleScope04(def);
    def.rule({
      when: () => true,
      style: tw('flex w-full min-w-0 items-center gap-2 text-foreground'),
    });
    return (r) => r.el('div', {}, [r.slot()]);
  },
});
