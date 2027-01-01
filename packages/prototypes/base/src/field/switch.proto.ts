import {
  defineAsHook,
  definePrototype,
  type AsHook,
  type Renderer,
  type DerivedHandle,
} from '@proto.ui/core/authoring';
import type { SwitchRootHookResult } from '../switch/types';
import { setupSwitchRoot } from '../switch/root.proto';
import { setupCheckedFieldControl } from './choice-report';
import { projectFieldControl } from './control-setup';

type FieldFacts = Record<'invalid' | 'pending', DerivedHandle<boolean>>;

/** A Switch that is the control of the Field around it. */
export const asFieldSwitch: AsHook<SwitchRootHookResult & FieldFacts> = defineAsHook({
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
