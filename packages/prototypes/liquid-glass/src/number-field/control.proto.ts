import type {
  NumberFieldControlExposes,
  NumberFieldPartProps,
} from '@proto.ui/prototypes-base/number-field';
import { definePrototype } from '@proto.ui/core/authoring';
import { asNumberFieldControl } from '@proto.ui/prototypes-base/number-field';
import { fieldsetRow, setupFieldPaint } from '../field-paint';
import { projectBase, useBaseVisual } from '../field/base-projection';

const prototype = definePrototype({
  name: 'liquid-glass-number-field-control',
  setup() {
    const inherited = asNumberFieldControl();
    const state = inherited.stateHandles!;
    const binding = inherited.getAsHookHandle?.('as-field-control');
    useBaseVisual((base) => {
      setupFieldPaint(
        base,
        {
          focus: state.focusVisible,
          disabled: state.disabled,
          invalid: binding?.state.invalid,
          row: fieldsetRow(base),
        },
        'block min-h-12 w-full min-w-0 flex-1 font-sans tabular-nums'
      );
    });
    // Base keeps the single host-owned physical editor.
    return () => null;
  },
});

export default projectBase<NumberFieldPartProps, NumberFieldControlExposes>(
  prototype,
  asNumberFieldControl.modules
);
