import { useBaseVisual } from './base-projection';
import { definePrototype, type Prototype } from '@proto.ui/core/authoring';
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
    if (typeof state === 'undefined' || typeof binding === 'undefined')
      throw new Error('[brutalist-field-textarea] Missing Base/Field facts.');
    useBaseVisual((base) => setupTextareaVisual(base, state, binding.state.invalid));
    return () => null;
  },
});

export default prototype as Prototype<FieldTextareaProps, FieldTextareaExposes>;
