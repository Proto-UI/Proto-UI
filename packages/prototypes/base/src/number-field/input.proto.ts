import { asControlLabel, defineAsHook, definePrototype } from '@proto.ui/core/authoring';
import { setupNumberFieldEditor } from './editor';

export const asNumberFieldInput = defineAsHook({
  name: 'as-number-field-input',
  setup(def) {
    const editor = setupNumberFieldEditor(def);
    asControlLabel().target(
      def.action('focusNumber', (run) => {
        if (!run.get(editor.disabled)) run.focusSelf({ reason: 'programmatic' });
      })
    );
    return editor;
  },
  projectHandle: (captured) => ({ ...captured, render: () => null }) as never,
});

export default definePrototype({
  name: 'base-number-field-input',
  setup() {
    asNumberFieldInput();
    return (r) => r.nativeControl();
  },
});
