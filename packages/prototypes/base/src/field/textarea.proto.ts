import { defineAsHook, definePrototype } from '@proto.ui/core/authoring';
import { setupTextareaEditor } from '../textarea/root.proto';
import { projectFieldControl } from './control-setup';
import { setupTextFieldControl } from './text-control';

export const asFieldTextarea = defineAsHook({
  name: 'as-field-textarea',
  setup(def) {
    const props = def.props.define({
      labelledBy: { type: 'string', default: '', empty: 'fallback' },
      describedBy: { type: 'string', default: '', empty: 'fallback' },
    });
    const check = def.action('checkRelations', (run) => {
      if (run.get(props.labelledBy) !== '' || run.get(props.describedBy) !== '')
        throw new Error('[field-textarea] Field owns label and description relationships.');
    });
    def.lifecycle.onCreated(check);
    def.observe([props.labelledBy, props.describedBy], check);
    return setupTextFieldControl(def, (policy) => setupTextareaEditor(def, policy), false);
  },
  projectHandle: (captured) =>
    projectFieldControl(captured, 'as-optional-field-control', () => null),
});

export default definePrototype({
  name: 'base-field-textarea',
  setup() {
    asFieldTextarea();
    return (r) => r.nativeControl();
  },
});
