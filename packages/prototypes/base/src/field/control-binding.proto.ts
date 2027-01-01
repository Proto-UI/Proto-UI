import { defineAsHook, type DefHandle, type RunHandle } from '@proto.ui/core';
import { asAccessible } from '@proto.ui/hooks';
import {
  FIELD_CONTEXT,
  FIELD_FAMILY,
  copyFieldValue,
  fieldRootMethod,
  normalizeFieldControlReport,
  rejectFieldDuplicates,
} from './shared';
import type {
  FieldControlBindingProps,
  FieldControlBindingHandles,
  FieldControlBindingStates,
  FieldControlReport,
} from './types';
function setup(def: DefHandle<FieldControlBindingProps>, optional = false) {
  def.anatomy.claim(FIELD_FAMILY, { role: 'control' });
  def.props.define({
    disabled: { type: 'boolean', empty: 'fallback' },
    readOnly: { type: 'boolean', empty: 'fallback' },
    required: { type: 'boolean', empty: 'fallback' },
  });
  def.props.setDefaults({ disabled: false, readOnly: false, required: false });
  const fieldDisabled = def.state.bool('fieldDisabled', false),
    fieldReadOnly = def.state.bool('fieldReadOnly', false),
    fieldRequired = def.state.bool('fieldRequired', false),
    invalid = def.state.bool('invalid', false),
    pending = def.state.bool('pending', false);
  for (const [key, state] of Object.entries({
    fieldDisabled,
    fieldReadOnly,
    fieldRequired,
    invalid,
    pending,
  }))
    def.expose.state(key, state);
  const errorKey = def.state.string('fieldErrorKey', '');
  const a11y = asAccessible();
  a11y.part(FIELD_FAMILY, { key: 'control' });
  a11y.state('disabled', fieldDisabled);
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
  let run: RunHandle<FieldControlBindingProps> | null = null,
    active = false,
    hasInitial = false;
  let report: FieldControlReport = {
    value: null,
    initialValue: null,
    focused: false,
    composing: false,
  };
  let controlPolicy = { disabled: false, readOnly: false, required: false };
  const readContext = (current: RunHandle<FieldControlBindingProps>) => {
    try {
      return optional
        ? current.context.tryRead(FIELD_CONTEXT)
        : current.context.read(FIELD_CONTEXT);
    } catch (error) {
      const code = (error as { code?: string })?.code;
      if (code === 'CONTEXT_DISCONNECTED' || (optional && code === 'CONTEXT_SUBSCRIPTION_REQUIRED'))
        return null;
      throw error;
    }
  };
  let syncRevision = 0;
  const sync = (current: RunHandle<FieldControlBindingProps>): boolean => {
    const revision = ++syncRevision;
    run = current;
    const parentContext = readContext(current);
    if (parentContext !== null) rejectFieldDuplicates(current, 'control');
    const ctx = parentContext ?? {
        disabled: false,
        readOnly: false,
        required: false,
        invalid: false,
        pending: false,
      },
      p = current.props.get();
    fieldDisabled.set(
      ctx.disabled || !!p.disabled || controlPolicy.disabled,
      'reason: field control disabled'
    );
    if (revision !== syncRevision) return false;
    fieldReadOnly.set(
      ctx.readOnly || !!p.readOnly || controlPolicy.readOnly,
      'reason: field control readonly'
    );
    if (revision !== syncRevision) return false;
    fieldRequired.set(
      ctx.required || !!p.required || controlPolicy.required,
      'reason: field control required'
    );
    if (revision !== syncRevision) return false;
    invalid.set(ctx.invalid, 'reason: field control invalid');
    if (revision !== syncRevision) return false;
    pending.set(ctx.pending, 'reason: field control pending');
    if (revision !== syncRevision) return false;
    errorKey.set(ctx.invalid ? 'error' : '', 'reason: field current error relation');
    return revision === syncRevision;
  };
  const notify = (reason: string) => {
    if (run === null) return;
    if (optional) {
      try {
        if (run.context.tryRead(FIELD_CONTEXT) === null) return;
      } catch (error) {
        if (
          ['CONTEXT_DISCONNECTED', 'CONTEXT_SUBSCRIPTION_REQUIRED'].includes(
            (error as { code?: string }).code ?? ''
          )
        )
          return;
        throw error;
      }
    }
    fieldRootMethod(run, '__fieldNotify')?.(reason);
  };
  // The Root reads states. These are read from the last report instead.
  const own = (key: 'disabled' | 'readOnly' | 'required') =>
    (run !== null && run.props.get()[key] === true) || controlPolicy[key];
  for (const [name, get] of Object.entries({
    __fieldActive: (): boolean => active,
    __fieldValue: () => copyFieldValue(report.value),
    __fieldInitialValue: () => copyFieldValue(report.initialValue ?? null),
    __fieldFocused: () => report.focused === true,
    __fieldComposing: () => report.composing === true,
    __fieldOwnDisabled: () => own('disabled'),
    __fieldOwnReadOnly: () => own('readOnly'),
    __fieldOwnRequired: () => own('required'),
    __fieldSubmits: (): boolean => false,
  }))
    def.expose.value(name, { get });
  for (const [name, method] of [
    ['__focusControl', 'focusSelf'],
    ['__resetControl', 'resetValue'],
  ] as const)
    def.expose.method(name, () => {
      const command = run?.anatomy.partsOf(FIELD_FAMILY, 'control')[0]?.getExpose(method);
      if (typeof command === 'function') command();
    });
  def.expose.method('reportField', (next: FieldControlReport): boolean => {
    if (run === null) return false;
    const previousReport = report;
    const normalized = normalizeFieldControlReport(next);
    // An invalid/throwing payload leaves both current value and initial baseline
    // untouched. A reentrant newer report must not be overwritten by this one.
    if (normalized === undefined || run === null || report !== previousReport) return false;
    const reason = normalized.reason ?? 'sync';
    if (
      (fieldDisabled.get() || fieldReadOnly.get()) &&
      (reason === 'input' || reason === 'change' || reason === 'compositionend')
    ) {
      // Editing policy does not extend a composition that has already ended.
      // Retire only that lifecycle fact; keep the canonical value/baseline and
      // do not turn a rejected edit into automatic onChange validation.
      if (
        reason === 'compositionend' &&
        normalized.composing === false &&
        report.composing === true
      ) {
        report = { ...report, composing: false };
        notify('sync');
      }
      return false;
    }
    report = {
      value: copyFieldValue(normalized.value),
      initialValue: hasInitial
        ? report.initialValue
        : copyFieldValue(
            normalized.initialValue === undefined ? normalized.value : normalized.initialValue
          ),
      focused: normalized.focused ?? report.focused,
      // A Context sync can reenter while unmount notifications drain. Its old
      // editor fact cannot restart composition on an inactive control lease.
      composing: active && (normalized.composing ?? report.composing),
    };
    hasInitial = true;
    notify(reason);
    return true;
  });
  def.expose.method(
    '__fieldSetPolicy',
    (next: { disabled?: boolean; readOnly?: boolean; required?: boolean }) => {
      if (run === null || next === null || typeof next !== 'object') return false;
      const disabled = next.disabled ?? false,
        readOnly = next.readOnly ?? false,
        required = next.required ?? false;
      if (
        typeof disabled !== 'boolean' ||
        typeof readOnly !== 'boolean' ||
        typeof required !== 'boolean'
      )
        return false;
      if (
        controlPolicy.disabled === disabled &&
        controlPolicy.readOnly === readOnly &&
        controlPolicy.required === required
      )
        return true;
      controlPolicy = { disabled, readOnly, required };
      if (sync(run)) notify('sync');
      return true;
    }
  );
  if (optional) def.context.trySubscribe(FIELD_CONTEXT, (current) => void sync(current));
  else def.context.subscribe(FIELD_CONTEXT, (current) => void sync(current));
  def.lifecycle.onCreated((current) => void sync(current));
  def.lifecycle.onMounted((current) => {
    active = true;
    if (sync(current)) notify('sync');
  });
  def.lifecycle.onUpdated((current) => {
    if (sync(current)) notify('sync');
  });
  def.props.watchAll((current) => {
    if (sync(current)) notify('sync');
  });
  def.lifecycle.onUnmounted(() => {
    active = false;
    // Focus and IME belong to the retired view; keep only its canonical value/baseline.
    report = { ...report, focused: false, composing: false };
    notify('sync');
  });
  def.lifecycle.onBeforeDispose(() => {
    syncRevision++;
    active = false;
    notify('sync');
    run = null;
  });
}
/** Generic atom: author explicitly bridges the control's canonical value and effective policy. */
export const asFieldControl = defineAsHook<
  FieldControlBindingProps,
  Record<string, unknown>,
  { state: FieldControlBindingStates },
  FieldControlBindingHandles
>({
  name: 'as-field-control',
  setup,
  projectHandle(result) {
    return {
      state: result.stateHandles!,
      report: result.getMethod!('reportField') as FieldControlBindingHandles['report'],
      setPolicy: result.getMethod!('__fieldSetPolicy') as FieldControlBindingHandles['setPolicy'],
    };
  },
});

/** The same canonical bridge with an optional parent Field; standalone controls retain their own policy. */
export const asOptionalFieldControl = defineAsHook<
  FieldControlBindingProps,
  Record<string, unknown>,
  { state: FieldControlBindingStates },
  FieldControlBindingHandles
>({
  name: 'as-optional-field-control',
  setup: (def) => setup(def, true),
  projectHandle(result) {
    return {
      state: result.stateHandles!,
      report: result.getMethod!('reportField') as FieldControlBindingHandles['report'],
      setPolicy: result.getMethod!('__fieldSetPolicy') as FieldControlBindingHandles['setPolicy'],
    };
  },
});
