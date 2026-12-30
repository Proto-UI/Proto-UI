import { definePrototype } from '@proto.ui/core/authoring';
import {
  asFieldTextarea,
  type FieldTextareaExposes,
  type FieldTextareaProps,
} from '@proto.ui/prototypes-base/field';
import { ROW_TEXTAREA } from '../content-surface';
import { fieldsetRow, setupFieldPaint } from '../field-paint';
import { projectBase, useBaseVisual } from './base-projection';

export type LiquidGlassFieldTextareaProps = FieldTextareaProps;
export type LiquidGlassFieldTextareaExposes = FieldTextareaExposes;

// Match the public Field-bound entry, not an ordinary Textarea plus a second
// bridge. Base retains optional Field policy, canonical reporting and exact
// label/description/error relationships on the same physical editor.
const prototype = definePrototype({
  name: 'liquid-glass-field-textarea',
  setup() {
    const inherited = asFieldTextarea();
    const state = inherited.stateHandles;
    const binding = inherited.getAsHookHandle!('as-optional-field-control');
    if (!state || !binding)
      throw new Error('[liquid-glass-field-textarea] Base Textarea and Field facts are required.');
    useBaseVisual((base) => {
      setupFieldPaint(
        base,
        {
          focus: state.focusVisible,
          disabled: state.disabled,
          invalid: binding.state.invalid,
          row: fieldsetRow(base),
          rowStyle: ROW_TEXTAREA,
        },
        'block min-h-24 w-full min-w-0 resize-y'
      );
    });
    // Base keeps the single host-owned physical editor.
    return () => null;
  },
});

export default projectBase<LiquidGlassFieldTextareaProps, LiquidGlassFieldTextareaExposes>(
  prototype,
  asFieldTextarea.modules
);
