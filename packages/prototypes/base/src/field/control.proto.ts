import type {
  FieldControlChangeDetail,
  FieldControlCompositionDetail,
  FieldControlValueChangeDetail,
} from './types';
import { defineAsHook, definePrototype, type DefHandle, type RunHandle } from '@proto.ui/core';
import { asAccessible, asFocusable, asTextControl, asControlLabel } from '@proto.ui/hooks';
import { declareTextControl } from '@proto.ui/module-text-control';
import { asFieldControl } from './control-binding.proto';
import { FIELD_CONTEXT, FIELD_LABEL_PAIR } from './shared';
import { createControlledEditReport } from './controlled-edit-report';
import type { FieldControlAsHookContract, FieldControlExposes, FieldControlProps } from './types';

function setupFieldControl(def: DefHandle<FieldControlProps, FieldControlExposes>) {
  const binding = asFieldControl();
  const accessible = asAccessible();
  def.props.define({
    value: { type: 'string', empty: 'fallback' },
    defaultValue: { type: 'string', empty: 'fallback' },
    disabled: { type: 'boolean', empty: 'fallback' },
    readOnly: { type: 'boolean', empty: 'fallback' },
    placeholder: { type: 'string', empty: 'fallback' },
    required: { type: 'boolean', empty: 'fallback' },
    name: { type: 'string', empty: 'fallback' },
    autoComplete: { type: 'string', empty: 'fallback' },
    inputMode: {
      type: 'enum',
      empty: 'fallback',
      options: ['none', 'text', 'tel', 'url', 'email', 'numeric', 'decimal', 'search'],
    },
    enterKeyHint: {
      type: 'enum',
      empty: 'fallback',
      options: ['enter', 'done', 'go', 'next', 'previous', 'search', 'send'],
    },
    ariaLabel: { type: 'string', empty: 'fallback' },
  });
  def.props.setDefaults({
    defaultValue: '',
    disabled: false,
    readOnly: false,
    placeholder: '',
    required: false,
    name: '',
    autoComplete: '',
    ariaLabel: '',
  });

  const control = asTextControl<FieldControlProps, 'single'>();
  const focusable = asFocusable<FieldControlProps>();
  focusable.configure({ disabled: false });
  const value = def.state.string('value', '');
  const disabled = def.state.bool('disabled', false);
  const readOnly = def.state.bool('readOnly', false);
  const composing = def.state.bool('composing', false);
  const ariaLabel = def.state.string('inputAriaLabel', '');
  const focused = focusable.focused;
  const focusVisible = focusable.focusVisible;

  def.expose.state('value', value);
  def.expose.state('disabled', disabled);
  def.expose.state('readOnly', readOnly);
  def.expose.state('focused', focused);
  def.expose.state('focusVisible', focusVisible);
  def.expose.state('composing', composing);
  def.expose.method('focusSelf', (options) => {
    if (!disabled.get()) focusable.focusSelf(options);
  });
  def.expose.method('blurSelf', () => focusable.blur());
  asControlLabel().target((_, request) => {
    if (!disabled.get() && request.isCurrent())
      focusable.focusSelf({ reason: request.source === 'pointer' ? 'pointer' : 'programmatic' });
  }, FIELD_LABEL_PAIR);
  def.expose.event('valueChange', { payload: 'json' });
  def.expose.event('change', { payload: 'json' });
  def.expose.event('compositionStart', { payload: 'json' });
  def.expose.event('compositionUpdate', { payload: 'json' });
  def.expose.event('compositionEnd', { payload: 'json' });

  accessible.role('textbox');
  accessible.name(ariaLabel);
  accessible.state('disabled', disabled);
  accessible.state('readOnly', readOnly);
  // Field owns exact anatomy relationships. External ID strings are not a fallback escape hatch.

  let initialValue = '',
    resetRun: RunHandle<FieldControlProps> | null = null;
  let viewEpoch = 0;
  let editingEpoch = 0;
  const reportEdit = (reason: 'input' | 'change' | 'compositionend' | 'sync') => {
    if (!resetRun) return;
    binding.report({
      value: control.snapshot()?.value ?? value.get(),
      focused: focused.get(),
      composing: composing.get(),
      reason,
    });
  };
  const controlledReports = createControlledEditReport(reportEdit);
  const notifyEdit = (
    run: RunHandle<FieldControlProps>,
    reason: 'input' | 'change' | 'compositionend'
  ) => {
    if (typeof run.props.get().value === 'string') {
      const revision = controlledReports.revision();
      reportEdit('sync');
      if (resetRun === run && controlledReports.revision() === revision)
        controlledReports.schedule(reason);
    } else reportEdit(reason);
  };
  def.expose.method(
    '__implicitSubmitEligible',
    () => focused.get() && !composing.get() && !control.snapshot()?.composing
  );
  def.expose.method('resetValue', () => {
    if (!resetRun) return false;
    const current = resetRun,
      epoch = viewEpoch,
      edit = ++editingEpoch;
    const isCurrent = () => resetRun === current && viewEpoch === epoch && editingEpoch === edit;
    controlledReports.cancel();
    const changed = control.resetValue(initialValue);
    if (!isCurrent()) return changed;
    if (!changed && typeof current.props.get().value === 'string')
      current.expose.emit('valueChange', {
        value: initialValue,
        composing: false,
        data: null,
        inputType: null,
      });
    if (!isCurrent()) return changed;
    value.set(control.snapshot()?.value ?? value.get(), 'reason: field reset canonical value');
    if (!isCurrent()) return changed;
    composing.set(false, 'reason: field reset composition');
    if (!isCurrent()) return changed;
    binding.report({
      value: value.get(),
      focused: focused.get(),
      composing: false,
      reason: 'sync',
    });
    return changed;
  });
  def.lifecycle.onMounted((run) => {
    resetRun = run;
  });
  def.lifecycle.onUnmounted(() => {
    controlledReports.cancel();
    viewEpoch++;
    resetRun = null;
    composing.set(false, 'reason: field control view composition retired');
  });
  def.lifecycle.onBeforeDispose(() => {
    controlledReports.cancel();
    viewEpoch++;
    syncRevision++;
    resetRun = null;
  });
  let minLength = -1,
    maxLength = -1,
    syncRevision = 0;
  const sync = (props: Readonly<FieldControlProps>) => {
    const revision = ++syncRevision;
    const controlled = typeof props.value === 'string';
    const nextDisabled = binding.state.fieldDisabled.get();
    const nextReadOnly = binding.state.fieldReadOnly.get();
    const nextRequired = binding.state.fieldRequired.get();
    if (disabled.get() !== nextDisabled || readOnly.get() !== nextReadOnly)
      controlledReports.cancel();
    disabled.set(nextDisabled, 'reason: field control sync disabled');
    if (revision !== syncRevision) return;
    readOnly.set(nextReadOnly, 'reason: field control sync readonly');
    if (revision !== syncRevision) return;
    ariaLabel.set(props.ariaLabel ?? '', 'reason: field control sync aria label');
    if (revision !== syncRevision) return;
    focusable.setDisabled(nextDisabled);
    if (revision !== syncRevision) return;
    control.sync({
      valueMode: controlled ? 'controlled' : 'uncontrolled',
      value: controlled ? props.value : undefined,
      defaultValue: props.defaultValue ?? '',
      disabled: nextDisabled,
      readOnly: nextReadOnly,
      placeholder: props.placeholder ?? '',
      required: nextRequired,
      name: props.name ?? '',
      autoComplete: props.autoComplete ?? '',
      minLength,
      maxLength,
      inputMode: props.inputMode,
      enterKeyHint: props.enterKeyHint,
    });
    if (revision !== syncRevision) return;
    value.set(control.snapshot()?.value ?? '', 'reason: field control sync value');
    if (revision !== syncRevision) return;
    binding.report({
      value: value.get(),
      focused: focused.get(),
      composing: composing.get(),
      reason: 'sync',
    });
  };
  def.context.subscribe(FIELD_CONTEXT, (run) => {
    const ctx = run.context.read(FIELD_CONTEXT);
    minLength = ctx.minLength;
    maxLength = ctx.maxLength;
    sync(run.props.get());
  });
  def.expose.state('required', binding.state.fieldRequired);
  for (const state of [
    binding.state.fieldDisabled,
    binding.state.fieldReadOnly,
    binding.state.fieldRequired,
  ])
    state.watch((run, event) => {
      if (event.type === 'next') sync(run.props.get());
    });
  focused.watch((run, event) => {
    if (event.type === 'next')
      binding.report({
        value: value.get(),
        focused: focused.get(),
        composing: composing.get(),
        reason: focused.get() ? 'sync' : 'blur',
      });
  });
  def.lifecycle.onCreated((run) => {
    const ctx = run.context.read(FIELD_CONTEXT);
    minLength = ctx.minLength;
    maxLength = ctx.maxLength;
    sync(run.props.get());
    initialValue = value.get();
  });
  def.props.watch(
    [
      'value',
      'defaultValue',
      'disabled',
      'readOnly',
      'placeholder',
      'required',
      'name',
      'autoComplete',
      'inputMode',
      'enterKeyHint',
      'ariaLabel',
    ],
    (run) => sync(run.props.get())
  );

  control.on('input', (run, event) => {
    const epoch = viewEpoch,
      edit = ++editingEpoch;
    value.set(control.snapshot()?.value ?? event.value, 'reason: field control value');
    if (resetRun !== run || viewEpoch !== epoch || editingEpoch !== edit) return;
    composing.set(event.composing, 'reason: field control composing');
    if (resetRun !== run || viewEpoch !== epoch || editingEpoch !== edit) return;
    const detail: FieldControlValueChangeDetail = Object.freeze({
      value: event.value,
      composing: event.composing,
      data: event.data,
      inputType: event.inputType,
    });
    run.expose.emit('valueChange', detail);
    if (resetRun !== run || viewEpoch !== epoch || editingEpoch !== edit) return;
    // Re-read the module after a synchronous controlled-owner response.
    value.set(control.snapshot()?.value ?? value.get(), 'reason: field canonical owner value');
    if (resetRun !== run || viewEpoch !== epoch || editingEpoch !== edit) return;
    notifyEdit(run, 'input');
  });
  control.on('change', (run, event) => {
    const epoch = viewEpoch,
      edit = ++editingEpoch;
    value.set(control.snapshot()?.value ?? event.value, 'reason: field control change value');
    if (resetRun !== run || viewEpoch !== epoch || editingEpoch !== edit) return;
    run.expose.emit('change', Object.freeze({ value: event.value }));
    if (resetRun !== run || viewEpoch !== epoch || editingEpoch !== edit) return;
    // A change-only commit is canonical input too. Re-read after the controlled owner's callback.
    value.set(control.snapshot()?.value ?? value.get(), 'reason: field change owner value');
    if (resetRun !== run || viewEpoch !== epoch || editingEpoch !== edit) return;
    notifyEdit(run, 'change');
  });
  const emitComposition = (
    run: RunHandle<FieldControlProps>,
    eventName: 'compositionStart' | 'compositionUpdate' | 'compositionEnd',
    event: { value: string; data: string | null }
  ) => {
    const detail: FieldControlCompositionDetail = Object.freeze({
      value: event.value,
      data: event.data,
    });
    run.expose.emit(eventName, detail);
  };
  control.on('compositionstart', (run, event) => {
    controlledReports.cancel();
    const epoch = viewEpoch,
      edit = ++editingEpoch;
    composing.set(true, 'reason: field control composition start');
    if (resetRun !== run || viewEpoch !== epoch || editingEpoch !== edit) return;
    binding.report({ value: value.get(), composing: true, reason: 'sync' });
    if (resetRun !== run || viewEpoch !== epoch || editingEpoch !== edit) return;
    emitComposition(run, 'compositionStart', event);
  });
  control.on('compositionupdate', (run, event) => {
    editingEpoch++;
    emitComposition(run, 'compositionUpdate', event);
  });
  control.on('compositionend', (run, event) => {
    const epoch = viewEpoch,
      edit = ++editingEpoch;
    composing.set(false, 'reason: field control composition end');
    if (resetRun !== run || viewEpoch !== epoch || editingEpoch !== edit) return;
    value.set(
      control.snapshot()?.value ?? event.value,
      'reason: field control composition end value'
    );
    if (resetRun !== run || viewEpoch !== epoch || editingEpoch !== edit) return;
    emitComposition(run, 'compositionEnd', event);
    if (resetRun !== run || viewEpoch !== epoch || editingEpoch !== edit) return;
    notifyEdit(run, 'compositionend');
  });
  return () => null;
}

export const asFieldTextControl = defineAsHook<
  FieldControlProps,
  FieldControlExposes,
  FieldControlAsHookContract
>({
  name: 'as-field-text-control',
  modules: [declareTextControl({ content: 'plain-text', lineMode: 'single', engine: 'host' })],
  setup: setupFieldControl,
});

const fieldControl = definePrototype({
  rootSurface: {
    resolution: { kind: 'declared', tag: 'input' },
    layout: {
      kind: 'explicit',
      targets: {
        react: 'inline-block',
        vue3: 'inline-block',
        vue2: 'inline-block',
        'web-components': 'inline-block',
        gpui: 'box',
        flutter: 'box',
      },
    },
  },
  name: 'base-field-control',
  modules: asFieldTextControl.modules,
  setup: setupFieldControl,
});
export default fieldControl;
