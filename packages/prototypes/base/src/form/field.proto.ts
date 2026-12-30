import {
  defineAsHook,
  definePrototype,
  type AsHook,
  type Definition,
  type StateHandle,
} from '@proto.ui/core/authoring';
import { asFieldRoot, type FieldRootHookResult } from '../field/root.proto';
import { FIELD_CONTEXT } from '../field/authoring';
import { copyFieldValue } from '../field/shared';
import { FORM_FAMILY } from './shared';
import { notifyFormFieldChanged } from './method';

type FieldRootRaw = {
  getFormSnapshot(): {
    value: unknown;
    active: boolean;
    implicitSubmit: boolean;
    validity: import('../field/types').FieldValiditySnapshot;
  };
  getStateValue(key: 'disabled'): boolean;
  resetValidation(): void;
  resetControlValue(): boolean;
};

function setupFormField(def: Definition) {
  const inherited = asFieldRoot();
  const inheritedRaw = (inherited as unknown as { __rawMethods?: FieldRootRaw }).__rawMethods;
  if (inheritedRaw === undefined) throw new Error('[form-field] Field Root raw methods required.');
  const syncRevision = (inherited as unknown as { __syncRevision?: StateHandle<number> })
    .__syncRevision;
  def.anatomy.claim(FORM_FAMILY, { role: 'field' });
  const props = def.props.define({
    name: { type: 'string', default: '', empty: 'fallback' },
  });
  const fieldContext = def.context.consumeOptional(FIELD_CONTEXT);
  let runtimeActive = false;
  let mounted = false;
  let nameValue = '';

  const notifyAction = def.action('formFieldNotify', (run) => {
    if (!runtimeActive) return;
    notifyFormFieldChanged(run);
  });
  const nameSync = def.action('formFieldNameSync', (run) => {
    nameValue = run.get(props.name) ?? '';
  });
  const created = def.action('formFieldCreated', (run) => {
    runtimeActive = true;
    nameValue = run.get(props.name) ?? '';
    void run;
  });
  const mountedAction = def.action('formFieldMounted', (run) => {
    runtimeActive = true;
    mounted = true;
    nameValue = run.get(props.name) ?? '';
    notifyFormFieldChanged(run);
  });
  const updatedAction = def.action('formFieldUpdated', (run) => {
    nameValue = run.get(props.name) ?? '';
    notifyFormFieldChanged(run);
  });
  const retired = def.action('formFieldRetired', () => {
    mounted = false;
  });
  const disposed = def.action('formFieldDisposed', () => {
    runtimeActive = false;
    mounted = false;
  });

  const formReset = (): boolean => {
    if (!mounted) return false;
    const reset = inheritedRaw.resetControlValue();
    if (!reset) return false;
    inheritedRaw.resetValidation();
    return true;
  };
  const formField = () => {
    const snap = inheritedRaw.getFormSnapshot();
    return {
      name: nameValue,
      value: copyFieldValue(snap.value as import('../field/types').FieldValue),
      disabled: inheritedRaw.getStateValue('disabled'),
      available: snap.active,
      implicitSubmit: snap.implicitSubmit,
      validity: snap.validity,
    };
  };
  def.expose.value('__formReset', formReset);
  def.expose.value('__formField', formField);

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
      ...(syncRevision === undefined ? [] : [syncRevision]),
    ],
    notifyAction
  );
  def.observe([props.name], nameSync);
  def.observe(fieldContext, notifyAction);
  def.lifecycle.onCreated(created);
  def.lifecycle.onMounted(mountedAction);
  def.lifecycle.onUpdated(updatedAction);
  def.lifecycle.onUnmounted(retired);
  def.lifecycle.onBeforeDispose(disposed);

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
  setup(def) {
    const result = setupFormField(def);
    return result.render;
  },
});
