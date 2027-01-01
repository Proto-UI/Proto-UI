import { defineAsHook, definePrototype, type Renderer } from '@proto.ui/core/authoring';
import { setupCheckboxRoot } from '../checkbox/root.proto';
import { setupCheckedFieldControl } from './choice-report';
import { projectFieldControl } from './control-setup';

/** A Checkbox that is the control of the Field around it. */
export const asFieldCheckbox = defineAsHook({
  name: 'as-field-checkbox',
  setup(def) {
    const { field, ...box } = setupCheckedFieldControl(def, (policy) =>
      setupCheckboxRoot(def, policy)
    );
    return { ...box, invalid: field.invalid, pending: field.pending };
  },
  projectHandle: (captured) =>
    projectFieldControl(captured, 'as-optional-field-control', (renderer: Renderer) =>
      renderer.slot()
    ),
});

export default definePrototype({
  name: 'base-field-checkbox',
  setup() {
    asFieldCheckbox();
    return (r) => r.el('div', {}, [r.slot()]);
  },
});
