import { projectBase } from '../field/base-projection';
import type {
  NumberFieldLabelExposes,
  NumberFieldPartProps,
} from '@proto.ui/prototypes-base/number-field';
import { definePrototype, tw } from '@proto.ui/core/authoring';
import { asNumberFieldLabel } from '@proto.ui/prototypes-base/number-field';
const prototype = definePrototype({
  name: 'brutalist-number-field-label',
  setup(def) {
    asNumberFieldLabel();
    def.rule({
      when: () => true,
      style: tw('block w-full font-heading text-sm font-bold leading-5 text-foreground'),
    });
    return (r) => r.el('div', {}, [r.slot()]);
  },
});

export default projectBase<NumberFieldPartProps, NumberFieldLabelExposes>(
  prototype,
  asNumberFieldLabel.modules
);
