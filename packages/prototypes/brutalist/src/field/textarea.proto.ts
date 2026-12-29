import { projectBase, defineBaseVisual } from './base-projection';
import { definePrototype } from '@proto.ui/core/authoring';
import {
  asFieldTextarea,
  type FieldTextareaProps,
  type FieldTextareaExposes,
} from '@proto.ui/prototypes-base/field';
import { setupTextareaVisual } from '../textarea/visual';

const useTextareaVisual = defineBaseVisual('brutalist-field-textarea-visual', setupTextareaVisual);

const prototype = definePrototype({
  name: 'brutalist-field-textarea',
  setup() {
    const textarea = asFieldTextarea();
    const binding = textarea.getAsHookHandle!('as-optional-field-control');
    if (!textarea.stateHandles || !binding)
      throw new Error('[brutalist-field-textarea] Missing Base/Field facts.');
    useTextareaVisual(textarea.stateHandles, binding.state.invalid);
    return () => null;
  },
});

export default projectBase<FieldTextareaProps, FieldTextareaExposes>(prototype, asFieldTextarea.modules);
