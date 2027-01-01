import { defineAsHook, definePrototype } from '@proto.ui/core/authoring';
import { setupInputEditor } from '../input/root.proto';
import { projectTextFieldControl, setupTextFieldControl } from './text-control';

export const asFieldTextControl = defineAsHook({
  name: 'as-field-text-control',
  setup(def) {
    const control = setupTextFieldControl(def, (policy) => setupInputEditor(def, policy));
    def.expose.action(
      '__implicitSubmitEligible',
      def.action<[], boolean>(
        'implicitSubmitEligible',
        (run) => run.get(control.focused) && !run.get(control.composing)
      )
    );
    return control;
  },
  projectHandle: (captured) => projectTextFieldControl(captured, 'as-field-control'),
});

export default definePrototype({
  name: 'base-field-control',
  setup() {
    asFieldTextControl();
    return (r) => r.nativeControl();
  },
});
