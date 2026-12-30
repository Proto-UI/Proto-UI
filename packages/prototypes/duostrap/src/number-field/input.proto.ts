import type {
  NumberFieldInputExposes,
  NumberFieldPartProps,
} from '@proto.ui/prototypes-base/number-field';
import { definePrototype, tw } from '@proto.ui/core/authoring';
import { asNumberFieldInput } from '@proto.ui/prototypes-base/number-field';
import { projectBase, useBaseVisual, type BaseStyleHandle } from '../field/base-projection';
import { setupInputVisual } from '../input/visual';

const prototype = definePrototype({
  name: 'duostrap-number-field-input',
  setup() {
    const inherited = asNumberFieldInput();
    useBaseVisual((base) => {
      setupInputVisual(base, inherited.stateHandles!);
      base.feedback.style.use(
        tw('mb-0 w-auto min-w-0 flex-1 tabular-nums') as unknown as BaseStyleHandle
      );
    });
    return () => null;
  },
});

export default projectBase<NumberFieldPartProps, NumberFieldInputExposes>(
  prototype,
  asNumberFieldInput.modules
);
