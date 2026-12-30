import type {
  NumberFieldLabelExposes,
  NumberFieldPartProps,
} from '@proto.ui/prototypes-base/number-field';
import { definePrototype, tw } from '@proto.ui/core/authoring';
import { projectBase } from '../field/base-projection';
import { asNumberFieldLabel } from '@proto.ui/prototypes-base/number-field';

const prototype = definePrototype({
  name: 'liquid-glass-number-field-label',
  setup(def) {
    asNumberFieldLabel();
    def.rule({
      when: () => true,
      style: tw('me-2 block w-full font-sans text-sm font-medium text-foreground'),
    });
    return (r) => r.slot();
  },
});

export default projectBase<NumberFieldPartProps, NumberFieldLabelExposes>(
  prototype,
  asNumberFieldLabel.modules
);
