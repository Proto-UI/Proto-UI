import { projectBase } from '../field/base-projection';
import type {
  NumberFieldRootProps,
  NumberFieldRootExposes,
} from '@proto.ui/prototypes-base/number-field';
import { definePrototype, tw } from '@proto.ui/core/authoring';
import { asNumberFieldRoot } from '@proto.ui/prototypes-base/number-field';
const prototype = definePrototype({
  name: 'brutalist-number-field-root',
  setup(def) {
    asNumberFieldRoot();
    def.rule({
      when: () => true,
      style: tw('flex w-full min-w-0 items-center gap-2 font-sans text-foreground'),
    });
    return (r) => r.el('div', {}, [r.slot()]);
  },
});

export default projectBase<NumberFieldRootProps, NumberFieldRootExposes>(
  prototype,
  asNumberFieldRoot.modules
);
