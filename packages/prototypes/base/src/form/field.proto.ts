import {
  defineAsHook,
  definePrototype,
  type AsHook,
  type Definition,
} from '@proto.ui/core/authoring';
import { asFieldRoot, type FieldRootHookResult } from '../field/root.proto';
import { FIELD_CONTEXT } from '../field/authoring';
import { copyFieldValue } from '../field/shared';
import { FORM_FAMILY } from './shared';
import { notifyFormFieldChanged } from './method';

function setupFormField(def: Definition) {
  const inherited = asFieldRoot();
  const inheritedRaw = inherited.__rawMethods;
  def.anatomy.claim(FORM_FAMILY, { role: 'field' });
  const props = def.props.define({
    name: { type: 'string', default: '', empty: 'fallback' },
  });
  const fieldContext = def.context.consumeOptional(FIELD_CONTEXT);

  const notifyAction = def.action('formFieldNotify', (run) => {
    if (inheritedRaw.isMounted()) notifyFormFieldChanged(run);
  });

  const formReset = (): boolean => {
    if (!inheritedRaw.isMounted()) return false;
    const reset = inheritedRaw.resetControlValue();
    if (!reset) return false;
    inheritedRaw.resetValidation();
    return true;
  };
  def.expose.value('__formReset', formReset);
  const snapshot = (name: string) => {
    const snap = inheritedRaw.getFormSnapshot();
    return {
      name,
      value: copyFieldValue(snap.value),
      disabled: inheritedRaw.getStateValue('disabled'),
      available: inheritedRaw.isMounted() && snap.active,
      implicitSubmit: snap.implicitSubmit,
      validity: snap.validity,
    };
  };
  def.expose.state('__collectionName', props.name);
  def.expose.value('__collectionSnapshot', snapshot);
  def.expose.action('__formField', def.action('readFormField', (run) => snapshot(run.get(props.name))));

  def.observe(
    [
      inherited.invalid,
      inherited.pending,
      inherited.dirty,
      inherited.touched,
      inherited.filled,
      inherited.focused,
      inherited.disabled,
      inherited.readOnly,
      inherited.required,
      props.name,
      inherited.__syncRevision,
    ],
    notifyAction
  );
  def.observe(fieldContext, notifyAction);
  def.lifecycle.onCreated(notifyAction);
  def.lifecycle.onMounted(notifyAction);
  def.lifecycle.onUpdated(notifyAction);

  return {
    ...inherited,
    render: inherited.render,
  };
}

export const asFormField: AsHook<FieldRootHookResult> = defineAsHook<FieldRootHookResult>({
  name: 'as-form-field',
  setup: setupFormField,
  projectHandle(captured) {
    return captured as unknown as FieldRootHookResult;
  },
});

export default definePrototype({
  name: 'base-form-field',
  setup() {
    return asFormField().render;
  },
});
