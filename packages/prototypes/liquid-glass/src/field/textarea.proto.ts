import { definePrototype } from '@proto.ui/core';
import {
  asFieldTextarea,
  type FieldTextareaExposes,
  type FieldTextareaProps,
} from '@proto.ui/prototypes-base/field';
import { ROW_TEXTAREA } from '../content-surface';
import { fieldsetRow, setupFieldPaint } from '../field-paint';

export type LiquidGlassFieldTextareaProps = FieldTextareaProps;
export type LiquidGlassFieldTextareaExposes = FieldTextareaExposes;

// Match the public Field-bound entry, not an ordinary Textarea plus a second
// bridge. Base retains optional Field policy, canonical reporting and exact
// label/description/error relationships on the same physical editor.
export default definePrototype<LiquidGlassFieldTextareaProps, LiquidGlassFieldTextareaExposes>({
  rootSurface: {
    resolution: { kind: 'declared', tag: 'textarea' },
    layout: {
      kind: 'explicit',
      targets: {
        react: 'block',
        vue3: 'block',
        vue2: 'block',
        'web-components': 'block',
        gpui: 'box',
        flutter: 'box',
      },
    },
  },
  name: 'liquid-glass-field-textarea',
  modules: asFieldTextarea.modules,
  setup(def) {
    const inherited = asFieldTextarea();
    const state = inherited.stateHandles;
    const binding = inherited.getAsHookHandle!('as-optional-field-control');
    if (!state || !binding)
      throw new Error('[liquid-glass-field-textarea] Base Textarea and Field facts are required.');
    setupFieldPaint(
      def,
      {
        focus: state.focusVisible,
        disabled: state.disabled,
        invalid: binding.state.invalid,
        row: fieldsetRow(def),
        rowStyle: ROW_TEXTAREA,
      },
      'block min-h-24 w-full min-w-0 resize-y'
    );
    return inherited.render;
  },
});
