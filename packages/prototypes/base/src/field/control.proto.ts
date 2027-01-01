import { defineAsHook, definePrototype } from '@proto.ui/core/authoring';
import { setupInputEditor } from '../input/root.proto';
import { projectFieldControl } from './control-setup';
import { setupTextFieldControl } from './text-control';

export const asFieldTextControl = defineAsHook({
  name: 'as-field-text-control',
  setup(def) {
    return setupTextFieldControl(def, (policy) => setupInputEditor(def, policy), true);
  },
  projectHandle: (captured) => projectFieldControl(captured, 'as-field-control', () => null),
});

export default definePrototype({
  name: 'base-field-control',
  setup() {
    asFieldTextControl();
    return (r) => r.nativeControl();
  },
});
