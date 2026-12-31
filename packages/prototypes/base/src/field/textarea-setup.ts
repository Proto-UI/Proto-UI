import { canonicalizeTextControlValue } from '@proto.ui/core';
import {
  asAccessible,
  asControlLabel,
  asFocusable,
  type ActionContext,
  type TemplateNode,
  type Definition,
  type FocusRequestOptions,
  type Renderer,
  type StateHandle,
} from '@proto.ui/core/authoring';
import { defineTextEdits } from '../field/controlled-edit-report';
import { asOptionalFieldControl } from '../field/control-binding.proto';
import { FIELD_LABEL_PAIR } from '../field/shared';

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

export type TextareaHookResult = {
  readonly value: StateHandle<string>;
  readonly disabled: StateHandle<boolean>;
  readonly readOnly: StateHandle<boolean>;
  readonly composing: StateHandle<boolean>;
  readonly focused: unknown;
  readonly focusVisible: unknown;
  readonly focusSelf: unknown;
  readonly blurSelf: unknown;
  readonly resetValue: unknown;
  readonly render: (renderer: Renderer) => TemplateNode | null;
};

const WRAP_MODES = ['soft', 'hard'] as const;

/** Definition-time composition only. The ordinary Textarea entry keeps explicit label associations. */
export function setupTextareaRoot(
  def: Definition,
  options: TextareaRootSetupOptions = {}
): TextareaHookResult {
  const fieldBinding = typeof options.fieldBinding === 'boolean' && options.fieldBinding;
  const binding = fieldBinding ? asOptionalFieldControl() : undefined;
  const bindingState = binding?.authoringState;
  const accessible = asAccessible();
  const props = def.props.define({
    value: { type: 'string', optional: true },
    defaultValue: { type: 'string', default: '', empty: 'fallback' },
    placeholder: { type: 'string', default: '', empty: 'fallback' },
    rows: { type: 'number', default: 2, empty: 'fallback' },
    name: { type: 'string', default: '', empty: 'fallback' },
    autoComplete: { type: 'string', default: '', empty: 'fallback' },
    minLength: { type: 'number', default: -1, empty: 'fallback' },
    maxLength: { type: 'number', default: -1, empty: 'fallback' },
    wrap: { type: 'enum', options: WRAP_MODES, default: 'soft', empty: 'fallback' },
    ariaLabel: { type: 'string', default: '', empty: 'fallback' },
    labelledBy: { type: 'string', default: '', empty: 'fallback' },
    describedBy: { type: 'string', default: '', empty: 'fallback' },
  });
  const localPolicy = fieldBinding
    ? undefined
    : def.props.define({
        disabled: { type: 'boolean', default: false, empty: 'fallback' },
        readOnly: { type: 'boolean', default: false, empty: 'fallback' },
        required: { type: 'boolean', default: false, empty: 'fallback' },
      });

  const creationControlled = def.state.define<boolean>('__authoring_controlledMode', {
    initialize: (read) => read.get(props.value).kind === 'present',
  });
  const initialValue = def.state.define<string>('__authoring_initialValue', {
    initialize: (read) => {
      const controlled = read.get(props.value);
      return canonicalizeTextControlValue(
        controlled.kind === 'present' ? controlled.value : read.get(props.defaultValue),
        'multiline'
      );
    },
  });
  const value = def.state.define<string>('value', {
    initialize: (read) => read.get(initialValue),
  });
  const disabled = def.state.define<boolean>('disabled', { initialize: () => false });
  const readOnly = def.state.define<boolean>('readOnly', { initialize: () => false });
  const composing = def.state.define<boolean>('composing', { initialize: () => false });
  const ariaLabel = def.state.define<string>('textareaAriaLabel', {
    initialize: (read) => read.get(props.ariaLabel),
  });
  const labelledBy = def.state.define<string>('textareaLabelledBy', {
    initialize: (read) => read.get(props.labelledBy),
  });
  const describedBy = def.state.define<string>('textareaDescribedBy', {
    initialize: (read) => read.get(props.describedBy),
  });
  const requiredState = def.state.define<boolean>('__authoring_required', {
    initialize: () => false,
  });
  const focusDisabled = def.state.define<boolean>('__authoring_focusDisabled', {
    initialize: () => false,
  });
  const focusSignal = def.state.define<number>('__authoring_fieldTextareaFocus', {
    initialize: () => 0,
  });

  const focusable = asFocusable();
  focusable.configure({ disabled: focusDisabled });

  accessible.role('textbox');
  accessible.name(ariaLabel);
  if (typeof binding === 'undefined') {
    accessible.state('disabled', disabled);
    accessible.state('readOnly', readOnly);
    accessible.relation('labelledBy', { target: labelledBy });
    accessible.relation('describedBy', { target: describedBy });
  }

  const edits = defineTextEdits(def, {
    value,
    initialValue,
    creationControlled,
    valueProp: props.value,
    composing,
    focused: focusable.focused,
    disabled,
    readOnly,
    binding,
    multiline: true,
  });
  let mounted = false;
  let pendingFocus: { options?: FocusRequestOptions } | undefined;

  const readPolicy = (run: ActionContext) => {
    if (typeof binding !== 'undefined') return binding.readPolicy(run);
    return {
      disabled: run.get(localPolicy!.disabled),
      readOnly: run.get(localPolicy!.readOnly),
      required: run.get(localPolicy!.required),
    };
  };

  const processFocus = def.action('fieldTextareaFocus', (run) => {
    const pending = pendingFocus;
    if (typeof pending === 'undefined') return;
    if (!mounted) {
      pendingFocus = undefined;
      return;
    }
    if (readPolicy(run).disabled) {
      queueMicrotask(() => {
        if (Object.is(pendingFocus, pending)) pendingFocus = undefined;
      });
      return;
    }
    pendingFocus = undefined;
    run.focusSelf(pending.options);
  });
  def.observe(focusSignal, processFocus);
  const retryFocus = def.action('fieldTextareaRetryFocus', (run) => {
    const pending = pendingFocus;
    if (typeof pending === 'undefined') return;
    if (!mounted) {
      pendingFocus = undefined;
      return;
    }
    if (run.get(focusDisabled) || readPolicy(run).disabled) return;
    pendingFocus = undefined;
    run.focusSelf(pending.options);
  });
  def.observe(focusDisabled, retryFocus);

  const focusSelfAction = def.action<[FocusRequestOptions?], void>('focusSelf', (run, options) => {
    pendingFocus = { options };
    run.set(focusSignal, (run.get(focusSignal) as number) + 1);
  });

  const native = def.native.textControl({
    lineMode: 'multiline',
    value: props.value,
    defaultValue: props.defaultValue,
    disabled,
    readOnly,
    placeholder: props.placeholder as never,
    rows: props.rows as never,
    required: requiredState,
    name: props.name as never,
    autoComplete: props.autoComplete as never,
    minLength: props.minLength as never,
    maxLength: props.maxLength as never,
    wrap: props.wrap as never,
    onEdit: edits.onEdit,
  });

  const syncIn = (run: ActionContext, report = true) => {
    if (fieldBinding && (Boolean(run.get(props.labelledBy)) || Boolean(run.get(props.describedBy))))
      throw new Error(
        '[field-textarea] Field owns label and description relationships; external ID inputs are not admitted.'
      );
    const policy = readPolicy(run);
    const nextDisabled = policy.disabled;
    const nextReadOnly = policy.readOnly;
    const nextRequired = policy.required;
    if (
      (run.get(disabled) as boolean) !== nextDisabled ||
      (run.get(readOnly) as boolean) !== nextReadOnly
    )
      edits.cancelReport(run);
    run.set(disabled, nextDisabled);
    run.set(readOnly, nextReadOnly);
    run.set(requiredState, nextRequired);
    run.set(focusDisabled, nextDisabled);
    run.set(ariaLabel, run.get(props.ariaLabel));
    run.set(labelledBy, run.get(props.labelledBy));
    run.set(describedBy, run.get(props.describedBy));
    if (run.get(creationControlled) as boolean) {
      const provided = run.get(props.value);
      if (provided.kind === 'present')
        run.set(value, canonicalizeTextControlValue(provided.value, 'multiline'));
    }
    if (report) edits.report(run, 'sync');
  };
  const syncAction = def.action('syncFieldTextarea', (run) => syncIn(run, true));

  def.observe(
    [
      props.value,
      props.defaultValue,
      props.placeholder,
      props.rows,
      props.name,
      props.autoComplete,
      props.minLength,
      props.maxLength,
      props.wrap,
      props.ariaLabel,
      props.labelledBy,
      props.describedBy,
      ...(typeof localPolicy !== 'undefined'
        ? [localPolicy.disabled, localPolicy.readOnly, localPolicy.required]
        : []),
    ],
    syncAction
  );
  if (typeof bindingState !== 'undefined')
    def.observe(
      [bindingState.fieldDisabled, bindingState.fieldReadOnly, bindingState.fieldRequired],
      syncAction
    );
  def.lifecycle.onCreated(
    def.action('createdFieldTextarea', (run) => {
      syncIn(run, true);
    })
  );
  def.lifecycle.onMounted(
    def.action('mountTextFocus', () => {
      mounted = true;
    })
  );
  const retireFocus = def.action('retireTextFocus', () => {
    mounted = false;
    pendingFocus = undefined;
  });
  def.lifecycle.onUnmounted(retireFocus);
  def.lifecycle.onBeforeDispose(retireFocus);
  def.observe(
    focusable.focused,
    def.action('reportTextFocus', (run) => {
      edits.report(run, run.get(focusable.focused) ? 'sync' : 'blur');
    })
  );

  asControlLabel().target(
    def.action<[], void>('fieldTextareaLabelActivate', () => {}),
    fieldBinding ? FIELD_LABEL_PAIR : undefined
  );

  def.expose.state('value', value);
  def.expose.state('disabled', disabled);
  def.expose.state('readOnly', readOnly);
  def.expose.state('focused', focusable.focused);
  def.expose.state('focusVisible', focusable.focusVisible);
  def.expose.state('composing', composing);
  def.expose.action('focusSelf', focusSelfAction);
  def.expose.method('blurSelf', focusable.blurSelf);
  if (typeof binding !== 'undefined') {
    def.expose.method('__fieldNativeReset', native.resetValue);
    def.expose.value('resetValue', binding.resetText);
  } else def.expose.method('resetValue', native.resetValue);

  return {
    value,
    disabled,
    readOnly,
    composing,
    focused: focusable.focused,
    focusVisible: focusable.focusVisible,
    focusSelf: focusSelfAction,
    blurSelf: focusable.blurSelf,
    resetValue: native.resetValue,
    render: (renderer) => renderer.nativeControl(),
  };
}
