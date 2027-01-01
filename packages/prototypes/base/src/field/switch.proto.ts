import { defineAsHook, definePrototype, type Renderer } from '@proto.ui/core/authoring';
import { setupSwitchRoot } from '../switch/root.proto';
import { setupCheckedFieldControl } from './choice-report';
import { projectFieldControl } from './control-setup';

/** A Switch that is the control of the Field around it. */
export const asFieldSwitch = defineAsHook({
  name: 'as-field-switch',
  setup(def) {
    const { field, ...root } = setupCheckedFieldControl(def, (policy) =>
      setupSwitchRoot(def, policy)
    );
    def.expose.action('resetValue', root.resetValue);
    return {
      ...root,
      readOnly: field.readOnly,
      required: field.required,
      invalid: field.invalid,
      pending: field.pending,
    };
  },
  projectHandle: (captured) =>
    projectFieldControl(captured, 'as-optional-field-control', (renderer: Renderer) =>
      renderer.slot()
    ),
});

export default definePrototype({
  name: 'base-field-switch',
  setup() {
    asFieldSwitch();
    return (r) => r.el('div', {}, [r.slot()]);
  },
});
