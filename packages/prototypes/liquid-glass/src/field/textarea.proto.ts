import { ROW_TEXTAREA, FIELD_DISABLED } from '../content-surface';
import { setupFieldPaint04 } from '../field/paint04';
import { asFieldTextarea } from '@proto.ui/prototypes-base/field/textarea/proto';
import type { Prototype } from '@proto.ui/core/authoring';
import { definePrototype } from '@proto.ui/core/authoring';
import {
  type FieldTextareaExposes,
  type FieldTextareaProps,
} from '@proto.ui/prototypes-base/field';

export type LiquidGlassFieldTextareaProps = FieldTextareaProps;
export type LiquidGlassFieldTextareaExposes = FieldTextareaExposes;

// Match the public Field-bound entry, not an ordinary Textarea plus a second
// bridge. Base retains optional Field policy, canonical reporting and exact
// label/description/error relationships on the same physical editor.
const prototype = definePrototype({
  name: 'liquid-glass-field-textarea',
  setup(def) {
    const state = asFieldTextarea();
    setupFieldPaint04(
      def,
      state.focusVisible,
      state.disabled,
      state.invalid,
      'block min-h-24 w-full min-w-0 resize-y',
      '',
      ROW_TEXTAREA,
      FIELD_DISABLED,
      true
    );
    return (r) => r.nativeControl();
  },
});

export default prototype as Prototype<
  LiquidGlassFieldTextareaProps,
  LiquidGlassFieldTextareaExposes
>;
