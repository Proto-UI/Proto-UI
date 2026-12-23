import { defineAsHook, definePrototype, type DefHandle, type RunHandle } from '@proto.ui/core';
import { createControlledEditReport } from '../field/controlled-edit-report';
import { asAccessible, asFocusable, asTextControl, asControlLabel } from '@proto.ui/hooks';
import { asOptionalFieldControl } from '../field/control-binding.proto';
import { FIELD_LABEL_PAIR } from '../field/shared';
import type { FieldControlReport } from '../field/types';
import { declareTextControl } from '@proto.ui/module-text-control';
import type {
  TextareaRootAsHookContract,
  TextareaRootExposes,
  TextareaRootProps,
} from '../textarea/types';

type LegacyTextareaValueChangeDetail = Readonly<{
  value: string;
  composing: boolean;
  data: string | null;
  inputType: string | null;
}>;

type LegacyTextareaCompositionDetail = Readonly<{
  value: string;
  data: string | null;
}>;

export type {
  TextareaChangeDetail,
  TextareaCompositionDetail,
  TextareaRootAsHookContract,
  TextareaRootExposes,
  TextareaRootProps,
  TextareaRootStateHandles,
  TextareaValueChangeDetail,
} from '../textarea/types';

export type TextareaRootSetupOptions = Readonly<{ fieldBinding?: boolean }>;

// An absent controlled value resolves to null; other fields have declared defaults.
type ResolvedTextareaProps = Readonly<Omit<TextareaRootProps, 'value'> & { value?: string | null }>;

/** Definition-time composition only. The ordinary Textarea entry keeps explicit label associations. */
export function setupTextareaRoot(
  def: DefHandle<TextareaRootProps, TextareaRootExposes>,
  options: TextareaRootSetupOptions = {}
) {
  const binding = options.fieldBinding ? asOptionalFieldControl() : null;
  const accessible = asAccessible();
  def.props.define({
    value: { type: 'string', empty: 'fallback' },
    defaultValue: { type: 'string', empty: 'fallback' },
    disabled: { type: 'boolean', empty: 'fallback' },
    readOnly: { type: 'boolean', empty: 'fallback' },
    placeholder: { type: 'string', empty: 'fallback' },
    rows: { type: 'number', empty: 'fallback' },
    required: { type: 'boolean', empty: 'fallback' },
    name: { type: 'string', empty: 'fallback' },
    autoComplete: { type: 'string', empty: 'fallback' },
    minLength: { type: 'number', empty: 'fallback' },
    maxLength: { type: 'number', empty: 'fallback' },
    wrap: { type: 'enum', empty: 'fallback', options: ['soft', 'hard'] },
    ariaLabel: { type: 'string', empty: 'fallback' },
    labelledBy: { type: 'string', empty: 'fallback' },
    describedBy: { type: 'string', empty: 'fallback' },
  });
  def.props.setDefaults({
    defaultValue: '',
    disabled: false,
    readOnly: false,
    placeholder: '',
    rows: 2,
    required: false,
    name: '',
    autoComplete: '',
    minLength: -1,
    maxLength: -1,
    wrap: 'soft',
    ariaLabel: '',
    labelledBy: '',
    describedBy: '',
  });

  const control = asTextControl<TextareaRootProps>();
  const focusable = asFocusable<TextareaRootProps>();
  focusable.configure({ disabled: false });

  const value = def.state.string('value', '');
  const disabled = def.state.bool('disabled', false);
  const readOnly = def.state.bool('readOnly', false);
  const composing = def.state.bool('composing', false);
  const ariaLabel = def.state.string('textareaAriaLabel', '');
  const labelledBy = def.state.string('textareaLabelledBy', '');
  const describedBy = def.state.string('textareaDescribedBy', '');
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
  asControlLabel().target(
    (_, request) => {
      if (!disabled.get() && request.isCurrent())
        focusable.focusSelf({ reason: request.source === 'pointer' ? 'pointer' : 'programmatic' });
    },
    options.fieldBinding ? FIELD_LABEL_PAIR : undefined
  );
  def.expose.event('valueChange', { payload: 'json' });
  def.expose.event('change', { payload: 'json' });
  def.expose.event('compositionStart', { payload: 'json' });
  def.expose.event('compositionUpdate', { payload: 'json' });
  def.expose.event('compositionEnd', { payload: 'json' });

  accessible.role('textbox');
  accessible.name(ariaLabel);
  accessible.state('disabled', disabled);
  accessible.state('readOnly', readOnly);
  if (!binding) {
    accessible.relation('labelledBy', { target: labelledBy });
    accessible.relation('describedBy', { target: describedBy });
  }
  // The Field binding owns invalid/busy and part relationships. Do not replace
  // them with the ordinary Textarea's empty external-ID defaults.
  const reportField = (reason: FieldControlReport['reason'] = 'sync') =>
    binding?.report({
      value: control.snapshot()?.value ?? value.get(),
      focused: focused.get(),
      composing: composing.get(),
      reason,
    });
  const controlledReports = createControlledEditReport((reason) => {
    if (currentView) reportField(reason);
  });
  let valueMode: 'controlled' | 'uncontrolled' | null = null;
  const notifyEdit = (
    run: RunHandle<TextareaRootProps>,
    reason: 'input' | 'change' | 'compositionend'
  ) => {
    if (!binding) return;
    if (valueMode === 'controlled') {
      const revision = controlledReports.revision();
      reportField();
      if (currentView === run && controlledReports.revision() === revision)
        controlledReports.schedule(reason);
    } else reportField(reason);
  };
  let currentView: RunHandle<TextareaRootProps> | null = null;
  let viewEpoch = 0;
  let editingEpoch = 0;
  let syncRevision = 0;
  let initialValue = '';
  def.expose.method('resetValue', () => {
    if (!currentView) return false;
    const current = currentView,
      epoch = viewEpoch,
      edit = ++editingEpoch;
    const isCurrent = () => currentView === current && viewEpoch === epoch && editingEpoch === edit;
    controlledReports.cancel();
    const changed = control.resetValue(initialValue);
    if (!isCurrent()) return changed;
    composing.set(control.snapshot()?.composing ?? false, 'reason: textarea reset composition');
    if (!isCurrent()) return changed;
    value.set(control.snapshot()?.value ?? value.get(), 'reason: textarea reset canonical value');
    if (!isCurrent()) return changed;
    if (!changed && valueMode === 'controlled')
      current.expose.emit(
        'valueChange',
        Object.freeze({
          value: initialValue,
          composing: false,
          data: null,
          inputType: null,
        })
      );
    if (!isCurrent()) return changed;
    value.set(control.snapshot()?.value ?? value.get(), 'reason: textarea reset canonical value');
    if (isCurrent()) reportField();
    return changed;
  });
  def.lifecycle.onMounted((run) => {
    currentView = run;
    const epoch = ++viewEpoch;
    composing.set(control.snapshot()?.composing ?? false, 'reason: textarea mounted composition');
    if (currentView !== run || viewEpoch !== epoch) return;
    value.set(control.snapshot()?.value ?? value.get(), 'reason: textarea mounted value');
    if (currentView !== run || viewEpoch !== epoch) return;
    reportField();
  });
  def.lifecycle.onUnmounted(() => {
    controlledReports.cancel();
    currentView = null;
    viewEpoch++;
    // A later view retains value ownership, not the retired host's IME session.
    composing.set(false, 'reason: textarea view composition retired');
  });
  def.lifecycle.onBeforeDispose(() => {
    controlledReports.cancel();
    currentView = null;
    viewEpoch++;
    syncRevision++;
  });

  const sync = (props: ResolvedTextareaProps, report = true) => {
    const current = ++syncRevision;
    const isControlled = typeof props.value === 'string';
    valueMode ??= isControlled ? 'controlled' : 'uncontrolled';
    const nextDisabled = binding ? binding.state.fieldDisabled.get() : (props.disabled ?? false);
    const nextReadOnly = binding ? binding.state.fieldReadOnly.get() : (props.readOnly ?? false);
    const nextRequired = binding ? binding.state.fieldRequired.get() : (props.required ?? false);
    if (disabled.get() !== nextDisabled || readOnly.get() !== nextReadOnly)
      controlledReports.cancel();
    disabled.set(nextDisabled, 'reason: textarea sync disabled');
    if (current !== syncRevision) return;
    readOnly.set(nextReadOnly, 'reason: textarea sync readonly');
    if (current !== syncRevision) return;
    ariaLabel.set(props.ariaLabel ?? '', 'reason: textarea sync aria label');
    labelledBy.set(props.labelledBy ?? '', 'reason: textarea sync labelledby');
    describedBy.set(props.describedBy ?? '', 'reason: textarea sync describedby');
    focusable.setDisabled(nextDisabled);
    if (current !== syncRevision) return;
    control.sync({
      valueMode: isControlled ? 'controlled' : 'uncontrolled',
      value: isControlled ? props.value : undefined,
      defaultValue: props.defaultValue ?? '',
      disabled: nextDisabled,
      readOnly: nextReadOnly,
      placeholder: props.placeholder ?? '',
      rows: props.rows ?? 2,
      required: nextRequired,
      name: props.name ?? '',
      autoComplete: props.autoComplete ?? '',
      minLength: props.minLength ?? -1,
      maxLength: props.maxLength ?? -1,
      wrap: props.wrap ?? 'soft',
    });
    if (current !== syncRevision) return;
    value.set(control.snapshot()?.value ?? '', 'reason: textarea sync value');
    if (current !== syncRevision) return;
    if (report) reportField();
  };

  if (binding) {
    for (const state of [
      binding.state.fieldDisabled,
      binding.state.fieldReadOnly,
      binding.state.fieldRequired,
    ]) {
      state.watch((run, event) => {
        if (event.type === 'next') sync(run.props.get(), false);
      });
    }
    focused.watch((_run, event) => {
      if (event.type === 'next') reportField(focused.get() ? 'sync' : 'blur');
    });
    const checkRelations = (run: RunHandle<TextareaRootProps>) => {
      const raw = run.props.getRaw();
      if (raw.labelledBy || raw.describedBy)
        throw new Error(
          '[field-textarea] Field owns label and description relationships; external ID inputs are not admitted.'
        );
    };
    def.lifecycle.onCreated(checkRelations);
    def.props.watchRaw(['labelledBy', 'describedBy'], checkRelations);
  }
  def.lifecycle.onCreated((run) => {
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
      'rows',
      'required',
      'name',
      'autoComplete',
      'minLength',
      'maxLength',
      'wrap',
      'ariaLabel',
      'labelledBy',
      'describedBy',
    ],
    (run) => sync(run.props.get())
  );

  control.on('input', (run, event) => {
    const epoch = viewEpoch,
      edit = ++editingEpoch;
    value.set(control.snapshot()?.value ?? event.value, 'reason: textarea input value');
    if (currentView !== run || viewEpoch !== epoch || editingEpoch !== edit) return;
    composing.set(event.composing, 'reason: textarea input composing');
    if (currentView !== run || viewEpoch !== epoch || editingEpoch !== edit) return;
    const detail: LegacyTextareaValueChangeDetail = Object.freeze({
      value: event.value,
      composing: event.composing,
      data: event.data,
      inputType: event.inputType,
    });
    run.expose.emit('valueChange', detail);
    if (binding && currentView === run && epoch === viewEpoch && editingEpoch === edit)
      notifyEdit(run, 'input');
  });
  control.on('change', (run, event) => {
    const epoch = viewEpoch,
      edit = ++editingEpoch;
    value.set(control.snapshot()?.value ?? event.value, 'reason: textarea change value');
    if (currentView !== run || viewEpoch !== epoch || editingEpoch !== edit) return;
    run.expose.emit('change', Object.freeze({ value: event.value }));
    if (binding && currentView === run && epoch === viewEpoch && editingEpoch === edit)
      notifyEdit(run, 'change');
  });

  const emitComposition = (
    run: RunHandle<TextareaRootProps>,
    eventName: 'compositionStart' | 'compositionUpdate' | 'compositionEnd',
    event: { value: string; data: string | null }
  ) => {
    const detail: LegacyTextareaCompositionDetail = Object.freeze({
      value: event.value,
      data: event.data,
    });
    run.expose.emit(eventName, detail);
  };
  control.on('compositionstart', (run, event) => {
    controlledReports.cancel();
    const epoch = viewEpoch,
      edit = ++editingEpoch;
    composing.set(true, 'reason: textarea composition start');
    if (currentView !== run || viewEpoch !== epoch || editingEpoch !== edit) return;
    if (binding) reportField();
    if (currentView !== run || viewEpoch !== epoch || editingEpoch !== edit) return;
    emitComposition(run, 'compositionStart', event);
  });
  control.on('compositionupdate', (run, event) => {
    editingEpoch++;
    emitComposition(run, 'compositionUpdate', event);
  });
  control.on('compositionend', (run, event) => {
    const epoch = viewEpoch,
      edit = ++editingEpoch;
    composing.set(false, 'reason: textarea composition end');
    if (currentView !== run || viewEpoch !== epoch || editingEpoch !== edit) return;
    value.set(control.snapshot()?.value ?? event.value, 'reason: textarea composition end value');
    if (currentView !== run || viewEpoch !== epoch || editingEpoch !== edit) return;
    emitComposition(run, 'compositionEnd', event);
    if (binding && currentView === run && epoch === viewEpoch && editingEpoch === edit)
      notifyEdit(run, 'compositionend');
  });
  return () => null;
}

export const asTextareaRoot = defineAsHook<
  TextareaRootProps,
  TextareaRootExposes,
  TextareaRootAsHookContract
>({
  name: 'as-textarea-root',
  modules: [
    declareTextControl({
      content: 'plain-text',
      lineMode: 'multiline',
      engine: 'host',
    }),
  ],
  setup: setupTextareaRoot,
});

const textareaRoot = definePrototype({
  name: 'base-textarea-root',
  modules: asTextareaRoot.modules,
  setup: setupTextareaRoot,
});

export default textareaRoot;
