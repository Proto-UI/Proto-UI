import {
  asAccessible,
  asControlLabel,
  defineAsHook,
  definePrototype,
  type AsHook,
  type StateHandle,
} from '@proto.ui/core/authoring';
import { FIELD_CONTEXT, FIELD_FAMILY, FIELD_LABEL_PAIR } from './authoring';

export interface FieldLabelHookResult {
  readonly disabled: StateHandle<boolean>;
  readonly required: StateHandle<boolean>;
}
export const asFieldLabel: AsHook<FieldLabelHookResult> = defineAsHook<FieldLabelHookResult>({
  name: 'as-field-label',
  setup(def) {
    def.anatomy.claim(FIELD_FAMILY, { role: 'label' });
    const props = def.props.define({
      activation: { type: 'boolean', default: true, empty: 'fallback' },
    });
    const context = def.context.consume(FIELD_CONTEXT);
    const disabled = def.state.define<boolean>('disabled', { initialize: () => false });
    const required = def.state.define<boolean>('required', { initialize: () => false });
    const sync = def.action('syncLabel', (run) => {
      const field = run.get(context);
      run.set(disabled, field.disabled);
      run.set(required, field.required);
    });
    def.observe(context, sync);
    def.lifecycle.onCreated(sync);
    def.expose.state('disabled', disabled);
    def.expose.state('required', required);
    asAccessible().part(FIELD_FAMILY, { key: 'label' });
    const activation = def.derive<boolean>(
      'labelActivation',
      (read) => read.get(props.activation) && !read.get(context).disabled
    );
    asControlLabel().label({ naming: false, activation }, FIELD_LABEL_PAIR);
    return { disabled, required };
  },
  projectHandle(_captured, result) {
    return { ...result, render: (renderer: { slot(): unknown }) => renderer.slot() };
  },
});
const fieldLabel = definePrototype({
  name: 'base-field-label',
  setup() {
    asFieldLabel();
    return (r) => r.el('div', {}, [r.slot()]);
  },
});
export default fieldLabel;
