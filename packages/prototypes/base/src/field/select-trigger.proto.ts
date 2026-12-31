import {
  asAccessible,
  asControlLabel,
  defineAsHook,
  definePrototype,
  delay,
  type ActionContext,
  type ReadContext,
  type Definition,
  type StateHandle,
} from '@proto.ui/core/authoring';
import type { ExposeState } from '@proto.ui/core';
import { FIELD_CONTEXT, FIELD_FAMILY, FIELD_LABEL_PAIR } from './authoring';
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
  asHooks: { 'as-optional-field-control': FieldControlBindingHandles };
};

type FieldSelectTriggerHookResult = SelectTriggerHookResult & {
  invalid: StateHandle<boolean>;
  pending: StateHandle<boolean>;
  fieldRequired: StateHandle<boolean>;
};

function setupFieldSelectTrigger(def: Definition): FieldSelectTriggerHookResult {
  def.anatomy.claim(FIELD_FAMILY, { role: 'control' });
  const trigger = asFieldSelectTriggerCore();
  const props = def.props.define({
    readOnly: { type: 'boolean', default: false, empty: 'fallback' },
    required: { type: 'boolean', default: false, empty: 'fallback' },
  });
  const context = def.context.consumeOptional(FIELD_CONTEXT);
  const connected = def.state.define<boolean>('fieldConnected', { initialize: () => true });
  def.anatomy.subscribeParts(FIELD_FAMILY, 'root', (run, roots) =>
    run.set(connected, roots.length === 1)
  );
  const invalid = def.state.define<boolean>('invalid', { initialize: () => false });
  const pending = def.state.define<boolean>('pending', { initialize: () => false });
  const fieldRequired = def.state.define<boolean>('fieldRequired', { initialize: () => false });
  const fieldReadOnly = def.state.define<boolean>('fieldReadOnly', { initialize: () => false });
  const fieldDisabled = def.state.define<boolean>('fieldDisabled', { initialize: () => false });
  const policyDisabled = def.state.define<boolean>('policyDisabled', { initialize: () => false });
  const policyReadOnly = def.state.define<boolean>('policyReadOnly', { initialize: () => false });
  const policyRequired = def.state.define<boolean>('policyRequired', { initialize: () => false });
  const composing = def.state.define<boolean>('fieldComposing', { initialize: () => false });
  const errorKey = def.derive<string>('fieldErrorKey', (read) =>
    read.get(invalid) ? 'error' : ''
  );
  const active = def.state.define<boolean>('fieldActive', { initialize: () => false });
  const initialValue = def.state.define<string>('initialValue', { initialize: () => '' });
  const a11y = asAccessible();
  a11y.part(FIELD_FAMILY, { key: 'control' });
  a11y.state('readOnly', fieldReadOnly);
  a11y.state('required', fieldRequired);
  a11y.state('invalid', invalid);
  a11y.state('busy', pending);
  a11y.relation('labelledBy', {
    target: { kind: 'part', family: FIELD_FAMILY, role: 'label', key: 'label' },
  });
  a11y.relation('describedBy', {
    target: { kind: 'part', family: FIELD_FAMILY, role: 'description', key: 'description' },
  });
  a11y.relation('errorMessage', {
    target: { kind: 'part', family: FIELD_FAMILY, role: 'error', key: errorKey },
  });
  asControlLabel().target(
    def.action('focusControl', (run) => {
      if (!run.get(trigger.disabled)) run.focusSelf({ reason: 'programmatic' });
    }),
    FIELD_LABEL_PAIR
  );
  def.expose.state('invalid', invalid);
  def.expose.state('pending', pending);
  def.expose.state('fieldDisabled', fieldDisabled);
  def.expose.state('fieldReadOnly', fieldReadOnly);
  def.expose.state('fieldRequired', fieldRequired);
  def.expose.value('__fieldLease', {});
  const snapshot = (run: ReadContext) => ({
    value: run.get(trigger.fieldReportValue),
    initialValue: run.get(initialValue),
    focused: run.get(trigger.fieldReportFocused),
    composing: run.get(composing),
    disabled:
      run.get(policyDisabled) || run.get(trigger.localDisabled) || run.get(trigger.controlDisabled),
    readOnly:
      run.get(policyReadOnly) || run.get(props.readOnly) || run.get(trigger.controlReadOnly),
    required: run.get(policyRequired) || run.get(props.required),
    active: run.get(active),
  });
  def.expose.state('__fieldSnapshot', def.derive('fieldSnapshot', snapshot));
  const notify = (run: ActionContext, reason: string) => {
    if (!run.get(connected) || run.get(context).kind === 'none') return;
    const roots = run.anatomy.order.partsOf(FIELD_FAMILY, 'root');
    if (roots.length === 1) roots.at(0).call('__fieldNotify', reason);
  };
  const sync = def.action('syncField', (run) => {
    const field = run.get(context);
    const local = snapshot(run);
    const disabled = local.disabled || (field.kind === 'some' && field.value.disabled);
    const readOnly = local.readOnly || (field.kind === 'some' && field.value.readOnly);
    run.set(fieldDisabled, disabled);
    run.set(fieldReadOnly, readOnly);
    run.set(fieldRequired, local.required || (field.kind === 'some' && field.value.required));
    run.set(invalid, field.kind === 'some' && field.value.invalid);
    run.set(pending, field.kind === 'some' && field.value.pending);
    run.set(trigger.fieldDisabled, disabled);
    run.set(trigger.fieldReadOnly, readOnly);
  });
  def.observe([context, trigger.fieldReportTick], sync);
  const policies = [
    props.readOnly,
    props.required,
    trigger.localDisabled,
    policyDisabled,
    policyReadOnly,
    policyRequired,
  ] as const;
  def.observe(policies, sync);
  def.observe(
    policies,
    def.action('syncFieldPolicy', (run) => {
      if (run.get(active)) notify(run, 'sync');
    })
  );
  def.observe(
    trigger.fieldReportTick,
    def.action('deliverFieldReport', (run) => {
      if (run.get(active)) notify(run, run.get(trigger.fieldReportReason));
    })
  );
  def.expose.action(
    '__fieldSetPolicy',
    def.action<[{ disabled: boolean; readOnly: boolean; required: boolean }], boolean>(
      'setFieldPolicy',
      (run, policy) => {
        run.set(policyDisabled, policy.disabled === true);
        run.set(policyReadOnly, policy.readOnly === true);
        run.set(policyRequired, policy.required === true);
        return true;
      }
    )
  );
  def.lifecycle.onCreated(sync);
  def.lifecycle.onMounted(
    def.action('mountControl', (run) => {
      run.set(initialValue, run.get(trigger.fieldValue));
      run.set(active, true);
      notify(run, 'sync');
    })
  );
  def.lifecycle.onUnmounted(
    def.action('unmountControl', (run) => {
      run.set(active, false);
      run.set(composing, false);
      notify(run, 'sync');
    })
  );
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
      if (run.get(active) && !run.get(fieldDisabled) && !run.get(fieldReadOnly))
        notify(run, 'change');
    })
  );
  def.expose.action(
    'reportField',
    def.action<[{ value: string; reason: string; focused: boolean; composing: boolean }], boolean>(
      'reportField',
      (run, report) => {
        if (!run.get(active)) return false;
        const reason =
          report.reason === 'input' ||
          report.reason === 'change' ||
          report.reason === 'blur' ||
          report.reason === 'compositionend'
            ? report.reason
            : 'sync';
        if (
          (reason === 'input' || reason === 'change' || reason === 'compositionend') &&
          (run.get(fieldDisabled) || run.get(fieldReadOnly))
        ) {
          if (reason === 'compositionend' && report.composing === false) run.set(composing, false);
          return false;
        }
        run.set(trigger.fieldReportValue, report.value);
        if (report.focused === true || report.focused === false)
          run.set(trigger.fieldReportFocused, report.focused);
        if (report.composing === true || report.composing === false)
          run.set(composing, report.composing);
        run.set(trigger.fieldReportReason, reason);
        run.set(trigger.fieldReportTick, run.get(trigger.fieldReportTick) + 1);
        return true;
      }
    )
  );
  return { ...trigger, invalid, pending, fieldRequired };
}
export const asFieldSelectTrigger = defineAsHook({
  name: 'as-field-select-trigger',
  setup: setupFieldSelectTrigger,
  projectHandle(captured) {
    const binding = {
      state: captured.stateHandles,
      report: captured.getMethod?.('reportField'),
      setPolicy: captured.getMethod?.('__fieldSetPolicy'),
    };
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
