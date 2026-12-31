import { canonicalizeTextControlValue } from '@proto.ui/core';
import {
  asAccessible,
  asControlLabel,
  asFocusable,
  defineAsHook,
  definePrototype,
  type ActionContext,
  type AsHook,
  type TemplateNode,
  type Definition,
  type FocusRequestOptions,
  type Renderer,
  type StateHandle,
} from '@proto.ui/core/authoring';
import { asFieldControl } from './control-binding.proto';
import { FIELD_LABEL_PAIR } from './shared';
import { defineTextEdits } from './controlled-edit-report';

const INPUT_MODES = [
  '',
  'none',
  'text',
  'tel',
  'url',
  'email',
  'numeric',
  'decimal',
  'search',
] as const;
const ENTER_KEY_HINTS = ['', 'enter', 'done', 'go', 'next', 'previous', 'search', 'send'] as const;

type FieldControlHookResult = {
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

function setupFieldControl(def: Definition): FieldControlHookResult {
  const binding = asFieldControl();
  const bindingState = binding.authoringState;
  const accessible = asAccessible();
  const props = def.props.define({
    value: { type: 'string', optional: true },
    defaultValue: { type: 'string', default: '', empty: 'fallback' },
    placeholder: { type: 'string', default: '', empty: 'fallback' },
    name: { type: 'string', default: '', empty: 'fallback' },
    autoComplete: { type: 'string', default: '', empty: 'fallback' },
    inputMode: { type: 'enum', options: INPUT_MODES, default: '', empty: 'fallback' },
    enterKeyHint: { type: 'enum', options: ENTER_KEY_HINTS, default: '', empty: 'fallback' },
    ariaLabel: { type: 'string', default: '', empty: 'fallback' },
  });

  const creationControlled = def.state.define<boolean>('__authoring_controlledMode', {
    initialize: (read) => read.get(props.value).kind === 'present',
  });
  const initialValue = def.state.define<string>('__authoring_initialValue', {
    initialize: (read) => {
      const controlled = read.get(props.value);
      return canonicalizeTextControlValue(
        controlled.kind === 'present' ? controlled.value : read.get(props.defaultValue),
        'single'
      );
    },
  });
  const value = def.state.define<string>('value', {
    initialize: (read) => read.get(initialValue),
  });
  const disabled = def.state.define<boolean>('disabled', { initialize: () => false });
  const readOnly = def.state.define<boolean>('readOnly', { initialize: () => false });
  const composing = def.state.define<boolean>('composing', { initialize: () => false });
  const ariaLabel = def.state.define<string>('inputAriaLabel', {
    initialize: (read) => read.get(props.ariaLabel),
  });
  const minLength = def.state.define<number>('__authoring_minLength', { initialize: () => -1 });
  const maxLength = def.state.define<number>('__authoring_maxLength', { initialize: () => -1 });
  const requiredState = def.state.define<boolean>('__authoring_required', {
    initialize: () => false,
  });
  const focusDisabled = def.state.define<boolean>('__authoring_focusDisabled', {
    initialize: () => false,
  });
  const focusSignal = def.state.define<number>('__authoring_fieldControlFocus', {
    initialize: () => 0,
  });

  const focusable = asFocusable();
  focusable.configure({ disabled: focusDisabled });

  accessible.role('textbox');
  accessible.name(ariaLabel);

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
    multiline: false,
  });
  let mounted = false;
  let pendingFocus: { options?: FocusRequestOptions } | undefined;

  const processFocus = def.action('fieldControlFocus', (run) => {
    const pending = pendingFocus;
    if (typeof pending === 'undefined') return;
    if (!mounted) {
      pendingFocus = undefined;
      return;
    }
    if (binding.readPolicy(run).disabled) {
      queueMicrotask(() => {
        if (Object.is(pendingFocus, pending)) pendingFocus = undefined;
      });
      return;
    }
    pendingFocus = undefined;
    run.focusSelf(pending.options);
  });
  def.observe(focusSignal, processFocus);
  const retryFocus = def.action('fieldControlRetryFocus', (run) => {
    const pending = pendingFocus;
    if (typeof pending === 'undefined') return;
    if (!mounted) {
      pendingFocus = undefined;
      return;
    }
    if (run.get(focusDisabled) || binding.readPolicy(run).disabled) return;
    pendingFocus = undefined;
    run.focusSelf(pending.options);
  });
  def.observe(focusDisabled, retryFocus);

  const focusSelfAction = def.action<[FocusRequestOptions?], void>('focusSelf', (run, options) => {
    pendingFocus = { options };
    run.set(focusSignal, (run.get(focusSignal) as number) + 1);
  });

  const native = def.native.textControl({
    lineMode: 'single',
    value: props.value,
    defaultValue: props.defaultValue,
    disabled,
    readOnly,
    placeholder: props.placeholder as never,
    required: requiredState,
    name: props.name as never,
    autoComplete: props.autoComplete as never,
    minLength,
    maxLength,
    inputMode: props.inputMode as never,
    enterKeyHint: props.enterKeyHint as never,
    onEdit: edits.onEdit,
  });

  const syncIn = (run: ActionContext) => {
    const policy = binding.readPolicy(run);
    const context = run.get(binding.fieldContext);
    const nextMin = context.kind === 'some' ? context.value.minLength : -1;
    const nextMax = context.kind === 'some' ? context.value.maxLength : -1;
    const nextDisabled = policy.disabled;
    const nextReadOnly = policy.readOnly;
    if (
      (run.get(disabled) as boolean) !== nextDisabled ||
      (run.get(readOnly) as boolean) !== nextReadOnly
    )
      edits.cancelReport(run);
    run.set(disabled, nextDisabled);
    run.set(readOnly, nextReadOnly);
    run.set(requiredState, policy.required);
    run.set(focusDisabled, nextDisabled);
    run.set(ariaLabel, run.get(props.ariaLabel));
    run.set(minLength, nextMin);
    run.set(maxLength, nextMax);
    if (run.get(creationControlled) as boolean) {
      const provided = run.get(props.value);
      if (provided.kind === 'present')
        run.set(value, canonicalizeTextControlValue(provided.value, 'single'));
    }
    edits.report(run, 'sync');
  };
  const syncAction = def.action('syncFieldControl', syncIn);

  def.observe(
    [
      props.value,
      props.defaultValue,
      props.placeholder,
      props.name,
      props.autoComplete,
      props.inputMode,
      props.enterKeyHint,
      props.ariaLabel,
      bindingState.fieldDisabled,
      bindingState.fieldReadOnly,
      bindingState.fieldRequired,
    ] as never,
    syncAction
  );
  def.observe(binding.fieldContext, syncAction);
  def.lifecycle.onCreated(
    def.action('createdFieldControl', (run) => {
      syncIn(run);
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
    def.action<[], void>('fieldControlLabelActivate', () => {}),
    FIELD_LABEL_PAIR
  );

  def.expose.state('value', value);
  def.expose.state('disabled', disabled);
  def.expose.state('readOnly', readOnly);
  def.expose.state('focused', focusable.focused);
  def.expose.state('focusVisible', focusable.focusVisible);
  def.expose.state('composing', composing);
  def.expose.state('required', bindingState.fieldRequired);
  def.expose.action('focusSelf', focusSelfAction);
  def.expose.method('blurSelf', focusable.blurSelf);
  def.expose.method('__fieldNativeReset', native.resetValue);
  def.expose.value('resetValue', binding.resetText);
  def.expose.value('__implicitSubmitEligible', binding.textSubmitEligible);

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

export const asFieldTextControl: AsHook<FieldControlHookResult> =
  defineAsHook<FieldControlHookResult>({
    name: 'as-field-text-control',
    setup: setupFieldControl,
  });

const fieldControl = definePrototype({
  name: 'base-field-control',
  setup(def) {
    return setupFieldControl(def).render;
  },
});

export default fieldControl;
