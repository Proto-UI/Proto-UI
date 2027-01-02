import { ROW_FIELD, FIELD_DISABLED } from '../content-surface';
import { setupFieldPaint04 } from '../field/paint04';
import { definePrototype } from '@proto.ui/core/authoring';
import { asNumberFieldInput } from '@proto.ui/prototypes-base/number-field/input/proto';

const prototype = definePrototype({
  name: 'liquid-glass-number-field-input',
  setup(def) {
    const state = asNumberFieldInput();
    const invalid = def.derive<boolean>('liquidGlassNumberInvalid', () => false);
    setupFieldPaint04(
      def,
      state.focusVisible,
      state.disabled,
      invalid,
      'block min-h-12 w-full min-w-0 flex-1 font-sans tabular-nums',
      '',
      ROW_FIELD,
      FIELD_DISABLED,
      true
    );
    return (r) => r.nativeControl();
  },
});

export default prototype;
