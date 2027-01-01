import {
  asControlLabel,
  defineAsHook,
  definePrototype,
  delay,
  type Definition,
  type DerivedHandle,
} from '@proto.ui/core/authoring';
import type { ExposeState } from '@proto.ui/core';
import { FIELD_LABEL_PAIR } from './authoring';
import { setupFieldControl } from './control-setup';
import { SELECT_FAMILY } from '../select/authoring';
import { asFieldSelectTriggerCore, type SelectTriggerHookResult } from '../select/trigger.proto';
import type {
  SelectTriggerProps,
  SelectTriggerExposes,
  SelectTriggerAsHookContract,
} from '../select/types';
import type { FieldControlBindingProps, FieldControlBindingHandles } from './types';
export type FieldSelectTriggerProps = SelectTriggerProps & FieldControlBindingProps;
export type FieldSelectTriggerExposes = SelectTriggerExposes & {
  invalid: ExposeState<boolean>;
  pending: ExposeState<boolean>;
};
export type FieldSelectTriggerAsHookContract = SelectTriggerAsHookContract & {
  asHooks: { 'as-optional-field-control': Pick<FieldControlBindingHandles, 'state'> };
};

type FieldSelectTriggerHookResult = SelectTriggerHookResult & {
  invalid: DerivedHandle<boolean>;
  /** Portable handle for authoring rules; invalid is projected for legacy consumers. */
  fieldInvalid: DerivedHandle<boolean>;
  pending: DerivedHandle<boolean>;
  fieldRequired: DerivedHandle<boolean>;
};

function setupFieldSelectTrigger(def: Definition): FieldSelectTriggerHookResult {
  const trigger = asFieldSelectTriggerCore();
  const props = def.props.define({
    readOnly: { type: 'boolean', default: false, empty: 'fallback' },
    required: { type: 'boolean', default: false, empty: 'fallback' },
  });
  const initialValue = def.state.define<string>('initialValue', { initialize: () => '' });
  const active = def.state.define<boolean>('selectFieldActive', { initialize: () => false });
  const reset = def.action<[], boolean>('resetFieldSelect', (run) => {
    const roots = run.anatomy.order.partsOf(SELECT_FAMILY, 'root');
    if (!run.get(active) || roots.length !== 1) return false;
    roots.at(0).call('__resetValue', run.get(initialValue));
    return true;
  });
  const field = setupFieldControl<string>(def, {
    reset,
    value: trigger.fieldValue,
    initialValue,
    focused: trigger.focused,
    composing: def.derive<boolean>('selectComposing', () => false),
    disabled: def.derive<boolean>(
      'selectOwnDisabled',
      (read) => read.get(trigger.localDisabled) || read.get(trigger.controlDisabled)
    ),
    readOnly: def.derive<boolean>(
      'selectOwnReadOnly',
      (read) => read.get(props.readOnly) || read.get(trigger.controlReadOnly)
    ),
    required: props.required,
  });
  asControlLabel().target(
    def.action('focusControl', (run) => {
      if (!run.get(trigger.disabled)) run.focusSelf({ reason: 'programmatic' });
    }),
    FIELD_LABEL_PAIR
  );
  // The Root asks its trigger whether the Field lets a choice through.
  const sync = def.action('syncFieldPolicy', (run) => {
    run.set(trigger.fieldDisabled, run.get(field.disabled));
    run.set(trigger.fieldReadOnly, run.get(field.readOnly));
  });
  def.observe([field.disabled, field.readOnly], sync);
  def.lifecycle.onCreated(sync);
  def.lifecycle.onMounted(
    def.action('mountFieldSelect', (run) => {
      run.set(initialValue, run.get(trigger.fieldValue));
      run.set(active, true);
    })
  );
  def.lifecycle.onUnmounted(
    def.action('unmountFieldSelect', (run) => {
      run.set(active, false);
    })
  );
  def.expose.action('resetValue', reset);
  def.observe(
    trigger.focused,
    def.action('reportSelectBlur', (run) => {
      if (!run.get(trigger.focused)) field.notify(run, 'blur');
    })
  );
  // The Field hears of a choice after the owner had its turn to answer.
  const reported = def.state.define<number>('fieldReported', { initialize: () => 0 });
  const change = def.task<[], void>(
    'reportChange',
    { policy: 'parallel', lifetime: 'view' },
    async (task) => {
      const waited = await task.await(delay, 0);
      if (waited.kind === 'ok') task.set(reported, task.get(reported) + 1);
    }
  );
  def.observe(
    trigger.fieldChangeRequests,
    def.action('scheduleChange', (run) => {
      if (run.get(active)) run.start(change);
    })
  );
  def.observe(
    reported,
    def.action('notifyChange', (run) => {
      if (!run.get(field.disabled) && !run.get(field.readOnly)) field.notify(run, 'change');
    })
  );
  return {
    ...trigger,
    invalid: field.invalid,
    fieldInvalid: field.invalid,
    pending: field.pending,
    fieldRequired: field.required,
  };
}
export const asFieldSelectTrigger = defineAsHook({
  name: 'as-field-select-trigger',
  setup: setupFieldSelectTrigger,
  projectHandle(captured) {
    const binding = { state: captured.stateHandles };
    return {
      invalid: captured.stateHandles!.invalid,
      getAsHookHandle: (name: string) =>
        name === 'as-optional-field-control' ? binding : captured.getAsHookHandle?.(name),
    } as unknown as FieldSelectTriggerHookResult;
  },
});
export default definePrototype({
  name: 'base-field-select-trigger',
  setup() {
    asFieldSelectTrigger();
    return (r) => r.el('div', {}, [r.slot()]);
  },
});
