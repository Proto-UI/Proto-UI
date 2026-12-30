import type {
  NumberFieldRootProps,
  NumberFieldRootExposes,
} from '@proto.ui/prototypes-base/number-field';
import { definePrototype, tw } from '@proto.ui/core/authoring';
import { FIELDSET_ROWS } from '../fieldset/rows-context';
import { projectBase } from '../field/base-projection';
import { asNumberFieldRoot } from '@proto.ui/prototypes-base/number-field';

const prototype = definePrototype({
  name: 'liquid-glass-number-field-root',
  setup(def) {
    asNumberFieldRoot();
    const row = def.context.consumeOptional(FIELDSET_ROWS);
    def.rule({
      when: () => true,
      style: tw('flex w-full min-w-0 items-center font-sans text-foreground'),
    });
    def.rule({
      when: (read) => read.get(row).kind === 'some',
      style: tw('w-auto flex-1'),
    });
    return (r) => r.slot();
  },
});

export default projectBase<NumberFieldRootProps, NumberFieldRootExposes>(
  prototype,
  asNumberFieldRoot.modules
);
