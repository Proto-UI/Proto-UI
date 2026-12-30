import { projectTextControl } from './text-control';
import { useBaseVisual } from './base-projection';
import { definePrototype } from '@proto.ui/core/authoring';
import {
  asFieldTextarea,
  type FieldTextareaProps,
  type FieldTextareaExposes,
} from '@proto.ui/prototypes-base/field';
import { setupTextareaVisual } from '../textarea/visual';

const prototype = definePrototype({
  name: 'brutalist-field-textarea',
  setup() {
    const textarea = asFieldTextarea();
    const binding = textarea.getAsHookHandle!('as-optional-field-control');
    const state = textarea.stateHandles;
    if (!state || !binding) throw new Error('[brutalist-field-textarea] Missing Base/Field facts.');
    useBaseVisual((base) => setupTextareaVisual(base, state, binding.state.invalid));
    return () => null;
  },
});

export default projectTextControl<FieldTextareaProps, FieldTextareaExposes>(
  prototype,
  asFieldTextarea.modules
);
