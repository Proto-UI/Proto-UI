import { FORM_CONTEXT } from '../form/shared';
import { FIELDSET_CONTEXT } from '../fieldset/shared';
import {
  defineAsHook,
  definePrototype,
  equals,
  text,
  type ActionContext,
  type AsHook,
  type Definition,
  type FocusRequestOptions,
  type Option,
  type Renderer,
  type StateHandle,
  type TemplateNode,
} from '@proto.ui/core/authoring';
import { FIELD_CONTEXT } from './authoring';
import {
  FIELD_FAMILY,
  EMPTY_VALIDITY,
  copyFieldValue,
  copyValidity,
  isFilled,
  normalizeFieldValidationResult,
  rejectFieldDuplicatesFrom,
  type FieldContext,
  type FieldControlSnapshot,
} from './shared';
import type {
  FieldValue,
  FieldValidationMode,
  FieldValidationReason,
  FieldValidationRequest,
  FieldValidationResult,
  FieldValidityFlag,
  FieldValiditySnapshot,
} from './types';

const messages = {
  valueMissing: 'This field is required.',
  tooShort: 'The value is too short.',
  tooLong: 'The value is too long.',
  customError: 'Please correct this value.',
};

type StateKey =
  | 'invalid'
  | 'pending'
  | 'dirty'
  | 'touched'
  | 'filled'
  | 'focused'
  | 'disabled'
  | 'readOnly'
  | 'required';

type ControlInfo = {
  source: string;
  snapshot: FieldControlSnapshot;
  implicitSubmit: boolean;
};

type PropMirror = {
  disabled: boolean;
  readOnly: boolean;
  required: boolean;
  minLength: number;
  maxLength: number;
  invalidProvided: boolean;
  invalidValue: boolean;
  errorsProvided: boolean;
  errorsValue: string[];
  defaultInvalid: boolean;
  defaultErrors: string[];
  validationMode: FieldValidationMode;
  externalValidation: boolean;
};

const DEFAULT_PROPS: PropMirror = {
  disabled: false,
  readOnly: false,
  required: false,
  minLength: -1,
  maxLength: -1,
  invalidProvided: false,
  invalidValue: false,
  errorsProvided: false,
  errorsValue: [],
  defaultInvalid: false,
  defaultErrors: [],
  validationMode: 'onBlur',
  externalValidation: false,
};

function joinMessages(values: readonly string[]): string {
  let result = '';
  for (let i = 0; i < values.length; i++) {
    if (i > 0) result += ' ';
    result += values[i]!;
  }
  return result;
}

function setupFieldRoot(def: Definition) {
  def.anatomy.claim(FIELD_FAMILY, { role: 'root' });
  const props = def.props.define({
    disabled: { type: 'boolean', default: false, empty: 'fallback' },
    readOnly: { type: 'boolean', default: false, empty: 'fallback' },
    required: { type: 'boolean', default: false, empty: 'fallback' },
    minLength: {
      type: 'number',
      default: -1,
      empty: 'fallback',
      constraints: { integer: true, min: -1 },
    },
    maxLength: {
      type: 'number',
      default: -1,
      empty: 'fallback',
      constraints: { integer: true, min: -1 },
    },
    invalid: { type: 'boolean', optional: true, controlMode: 'dynamic', empty: 'fallback' },
    errors: { type: 'string-list', optional: true, controlMode: 'dynamic', empty: 'fallback' },
    defaultInvalid: { type: 'boolean', default: false, empty: 'fallback' },
    defaultErrors: { type: 'string-list', default: [], empty: 'fallback' },
    validationMode: {
      type: 'enum',
      options: ['onBlur', 'onChange', 'manual'],
      default: 'onBlur',
      empty: 'fallback',
    },
    externalValidation: { type: 'boolean', default: false, empty: 'fallback' },
  });
  const invalidState = def.state.define<boolean>('invalid', { initialize: () => false });
  const pendingState = def.state.define<boolean>('pending', { initialize: () => false });
  const dirtyState = def.state.define<boolean>('dirty', { initialize: () => false });
  const touchedState = def.state.define<boolean>('touched', { initialize: () => false });
  const filledState = def.state.define<boolean>('filled', { initialize: () => false });
  const focusedState = def.state.define<boolean>('focused', { initialize: () => false });
  const disabledState = def.state.define<boolean>('disabled', { initialize: () => false });
  const readOnlyState = def.state.define<boolean>('readOnly', { initialize: () => false });
  const requiredState = def.state.define<boolean>('required', { initialize: () => false });
  const syncRevisionState = def.state.define<number>('__authoring_fieldSyncRevision', {
    initialize: () => 0,
  });
  const states: Record<StateKey, StateHandle<boolean>> = {
    invalid: invalidState,
    pending: pendingState,
    dirty: dirtyState,
    touched: touchedState,
    filled: filledState,
    focused: focusedState,
    disabled: disabledState,
    readOnly: readOnlyState,
    required: requiredState,
  };
  const stateKeys: StateKey[] = [
    'invalid',
    'pending',
    'dirty',
    'touched',
    'filled',
    'focused',
    'disabled',
    'readOnly',
    'required',
  ];
  def.expose.state('invalid', invalidState);
  def.expose.state('pending', pendingState);
  def.expose.state('dirty', dirtyState);
  def.expose.state('touched', touchedState);
  def.expose.state('filled', filledState);
  def.expose.state('focused', focusedState);
  def.expose.state('disabled', disabledState);
  def.expose.state('readOnly', readOnlyState);
  def.expose.state('required', requiredState);
  const validationRequestEvent = def.expose.event<FieldValidationRequest>('validationRequest');
  const validityChangeEvent = def.expose.event<FieldValiditySnapshot>('validityChange');

  const initialContext: FieldContext = {
    ...EMPTY_VALIDITY,
    errorMessage: '',
    disabled: false,
    readOnly: false,
    required: false,
    minLength: -1,
    maxLength: -1,
  };

  let rootId = '';
  let runtimeActive = false;
  let runtimeGeneration = 0;
  let initialized = false;
  let mounted = false;
  let localInvalid = false;
  let touched = false;
  let registeredOnce = false;
  let localErrors: string[] = [];
  let flags: FieldValidityFlag[] = [];
  let status: FieldValiditySnapshot['status'] = 'unvalidated';
  let source = '';
  let lastValue: FieldValue = null;
  let revision = 0;
  let sequence = 0;
  let pending: { requestId: string; revision: number; source: string } | undefined;
  let previousDisabled = false;
  let previousReadOnly = false;
  let previousComposing = false;
  let previousRequired: boolean | undefined;
  let publicationDepth = 0;
  let afterPublication: FieldOperation | undefined;
  let currentContext: FieldContext = { ...initialContext };
  let canonical: Record<StateKey, boolean> = {
    invalid: false,
    pending: false,
    dirty: false,
    touched: false,
    filled: false,
    focused: false,
    disabled: false,
    readOnly: false,
    required: false,
  };
  let lastSyncedContext = currentContext;
  let lastImplicitSubmit: boolean | undefined;
  let propsMirror: PropMirror = { ...DEFAULT_PROPS };
  let formDisabled = false;
  let fieldsetDisabled = false;
  let controlCache: ControlInfo | undefined;
  type FieldOperation =
    | { kind: 'refresh' }
    | { kind: 'sync' }
    | { kind: 'reset' }
    | { kind: 'focus'; options?: FocusRequestOptions }
    | { kind: 'validity'; payload: FieldValiditySnapshot }
    | { kind: 'request'; generation: number; payload: FieldValidationRequest };
  type FieldRunner = (operation: FieldOperation) => boolean | undefined;
  let invokeRun: FieldRunner | undefined;

  def.context.provide(FIELD_CONTEXT, () => currentContext);

  const formContext = def.context.consumeOptional(FORM_CONTEXT);
  const fieldsetContext = def.context.consumeOptional(FIELDSET_CONTEXT);

  const invalidate = () => {
    revision++;
    pending = undefined;
  };

  const refreshControlFrom = (run: ActionContext): void => {
    try {
      const parts = run.anatomy.order.partsOf(FIELD_FAMILY, 'control');
      if (parts.length !== 1) {
        controlCache = undefined;
        return;
      }
      const part = parts.at(0);
      const read = part.getExpose<(() => FieldControlSnapshot) | { get(): FieldControlSnapshot }>(
        '__fieldSnapshot'
      );
      const snapshot = typeof read === 'function' ? read() : read?.get?.();
      if (typeof snapshot === 'undefined' || !snapshot.active) {
        controlCache = undefined;
        return;
      }
      const eligible = part.getExpose<() => boolean>('__implicitSubmitEligible');
      const implicitSubmit = typeof eligible === 'function' && eligible();
      const next = {
        source: part.id(),
        snapshot,
        implicitSubmit,
      };
      controlCache = next;
    } catch (error) {
      const code = (error as { code?: unknown })?.code;
      if (typeof code === 'string' && code === 'ANATOMY_CLAIM_INVALID') {
        controlCache = undefined;
        return;
      }
      throw error;
    }
  };

  const readPropsFrom = (run: ActionContext): PropMirror => {
    const invalid = run.get(props.invalid);
    const errors = run.get(props.errors);
    return {
      disabled: run.get(props.disabled),
      readOnly: run.get(props.readOnly),
      required: run.get(props.required),
      minLength: run.get(props.minLength),
      maxLength: run.get(props.maxLength),
      invalidProvided: invalid.kind === 'present',
      invalidValue: invalid.kind === 'present' ? invalid.value : false,
      errorsProvided: errors.kind === 'present',
      errorsValue: errors.kind === 'present' ? [...errors.value] : [],
      defaultInvalid: run.get(props.defaultInvalid),
      defaultErrors: [...run.get(props.defaultErrors)],
      validationMode: run.get(props.validationMode),
      externalValidation: run.get(props.externalValidation),
    };
  };

  const readContextDisabled = (run: ActionContext): { form: boolean; fieldset: boolean } => {
    const form = run.get(formContext) as Option<{ disabled: boolean }>;
    const fieldset = run.get(fieldsetContext) as Option<{ disabled: boolean }>;
    return {
      form: form.kind === 'some' && form.value.disabled,
      fieldset: fieldset.kind === 'some' && fieldset.value.disabled,
    };
  };

  const publishCurrent = (): void => {
    if (!runtimeActive || !initialized) return;
    const p = propsMirror;
    const found = controlCache;
    const snapshot = found?.snapshot;
    const nextSource = typeof found === 'undefined' ? '' : found.source;
    const nextValue = typeof snapshot === 'undefined' ? null : snapshot.value;
    const replaced = source !== nextSource;
    if (replaced || !equals(lastValue, nextValue)) {
      invalidate();
      source = nextSource;
      lastValue = copyFieldValue(nextValue);
      if (registeredOnce) {
        localInvalid = false;
        localErrors = [];
        flags = [];
        status = 'unvalidated';
      }
      if (typeof snapshot !== 'undefined') registeredOnce = true;
      if (replaced) touched = false;
    }
    const required = p.required || (typeof snapshot !== 'undefined' && snapshot.required);
    if (typeof previousRequired === 'boolean' && required !== previousRequired) {
      invalidate();
      localInvalid = false;
      localErrors = [];
      flags = [];
      status = 'unvalidated';
    }
    previousRequired = required;
    const disabled =
      p.disabled ||
      (typeof snapshot !== 'undefined' && snapshot.disabled) ||
      fieldsetDisabled ||
      formDisabled;
    const readOnly = p.readOnly || (typeof snapshot !== 'undefined' && snapshot.readOnly);
    if (previousDisabled !== disabled || previousReadOnly !== readOnly) invalidate();
    const composing = typeof snapshot !== 'undefined' && snapshot.composing;
    if (!previousComposing && composing) invalidate();
    previousComposing = composing;
    previousDisabled = disabled;
    previousReadOnly = readOnly;
    const controlled = p.invalidProvided;
    const invalid = controlled ? p.invalidValue : localInvalid;
    const errors = controlled ? (p.errorsProvided ? [...p.errorsValue] : []) : [...localErrors];
    const activeFlags: FieldValidityFlag[] = controlled
      ? invalid
        ? ['customError']
        : []
      : [...flags];
    const resolvedStatus = controlled ? (invalid ? 'invalid' : 'valid') : status;
    const waiting = typeof snapshot !== 'undefined' && typeof pending !== 'undefined';
    const errorMessage = joinMessages(errors);
    const next: FieldContext = {
      status:
        typeof snapshot === 'undefined' || (waiting && resolvedStatus === 'valid')
          ? 'unvalidated'
          : resolvedStatus,
      invalid,
      errors,
      flags: activeFlags,
      errorMessage:
        errorMessage !== ''
          ? errorMessage
          : joinMessages(activeFlags.map((flag) => messages[flag])),
      pending: waiting,
      touched,
      dirty: typeof snapshot !== 'undefined' && !equals(snapshot.value, snapshot.initialValue),
      filled: typeof snapshot !== 'undefined' && isFilled(snapshot.value),
      focused: typeof snapshot !== 'undefined' && snapshot.focused,
      disabled,
      readOnly,
      required,
      minLength: p.minLength,
      maxLength: p.maxLength,
    };
    currentContext = next;
    canonical = {
      invalid: next.invalid,
      pending: next.pending,
      dirty: next.dirty,
      touched: next.touched,
      filled: next.filled,
      focused: next.focused,
      disabled: next.disabled,
      readOnly: next.readOnly,
      required: next.required,
    };
  };

  const syncIntoRun = (run: ActionContext): void => {
    for (let i = 0; i < stateKeys.length; i++) {
      const key = stateKeys[i]!;
      run.set(states[key], canonical[key]);
    }
    const implicit = controlCache?.implicitSubmit;
    if (!equals(implicit, lastImplicitSubmit) || !equals(currentContext, lastSyncedContext)) {
      lastSyncedContext = currentContext;
      lastImplicitSubmit = implicit;
      run.set(syncRevisionState, run.get(syncRevisionState) + 1);
    }
  };

  const runner = def.action<[FieldOperation], boolean>('__fieldRun', (run, operation) => {
    if (operation.kind === 'refresh') refreshControlFrom(run);
    else if (operation.kind === 'sync') syncIntoRun(run);
    else if (operation.kind === 'validity') {
      if (runtimeActive) run.emit(validityChangeEvent, operation.payload);
    } else if (operation.kind === 'request') {
      if (
        runtimeActive &&
        runtimeGeneration === operation.generation &&
        typeof pending !== 'undefined' &&
        pending.requestId === operation.payload.requestId
      )
        run.emit(validationRequestEvent, operation.payload);
    } else if (operation.kind === 'reset' || operation.kind === 'focus') {
      const parts = run.anatomy.order.partsOf(FIELD_FAMILY, 'control');
      if (parts.length !== 1) return false;
      const part = parts.at(0);
      if (operation.kind === 'reset') {
        const reset = part.getExpose<() => void>('resetValue');
        if (typeof reset !== 'function') return false;
        reset();
      } else if (operation.kind === 'focus') {
        const focus = part.getExpose<(opts?: FocusRequestOptions) => void>('focusSelf');
        if (typeof focus !== 'function') return false;
        if (typeof operation.options === 'undefined') focus();
        else focus(operation.options);
      }
    } else return false;
    return true;
  });
  def.expose.method('__fieldRun', runner);

  const runAction = (operation: FieldOperation): boolean => {
    if (typeof invokeRun !== 'function') return false;
    const result = invokeRun(operation);
    return typeof result === 'boolean' && result;
  };

  const refreshControlSync = (): void => {
    runAction({ kind: 'refresh' });
  };

  const publishInAction = (run: ActionContext): void => {
    publishCurrent();
    syncIntoRun(run);
  };

  const publishFromRaw = (): void => {
    publicationDepth++;
    try {
      publishCurrent();
      runAction({ kind: 'sync' });
    } finally {
      publicationDepth--;
      if (publicationDepth === 0) {
        const notify = afterPublication;
        afterPublication = undefined;
        if (typeof notify !== 'undefined') runAction(notify);
      }
    }
  };

  const emitResult = (): void => {
    if (!runtimeActive) return;
    const payload: FieldValiditySnapshot = {
      ...copyValidity(currentContext),
      invalid: localInvalid,
      errors: [...localErrors],
      flags: [...flags],
      status,
      pending: false,
    };
    runAction({ kind: 'validity', payload });
  };

  // 先提交请求编号，pending 订阅者即使销毁 Root 也不会抹去本次返回值。
  const pendingPublication = def.state.define<string>('__authoring_pendingPublication', {
    initialize: () => '',
  });
  def.observe(
    pendingPublication,
    def.action('publishPendingValidation', (run) => {
      if (typeof pending !== 'undefined' && pending.requestId === run.get(pendingPublication))
        publishFromRaw();
    })
  );
  const validate = (
    run: ActionContext,
    reason: FieldValidationReason = 'manual'
  ): string | null => {
    refreshControlSync();
    publishFromRaw();
    if (!runtimeActive || !mounted) return null;
    const found = controlCache;
    const p = propsMirror;
    if (typeof found === 'undefined' || canonical.disabled || found.snapshot.composing) return null;
    if (reason !== 'blur' && reason !== 'change' && reason !== 'manual') return null;
    invalidate();
    const value = found.snapshot.value;
    flags = canonical.required && !isFilled(value) ? ['valueMissing'] : [];
    if (typeof value === 'string' && value !== '') {
      const length = text.utf16Length(value);
      if (p.minLength >= 0 && length < p.minLength) flags = [...flags, 'tooShort'];
      if (p.maxLength >= 0 && length > p.maxLength) flags = [...flags, 'tooLong'];
    }
    localInvalid = flags.length > 0;
    localErrors = [];
    status = localInvalid ? 'invalid' : 'valid';
    if (!localInvalid && p.externalValidation) {
      const generation = runtimeGeneration;
      sequence++;
      const requestId =
        'field-' + rootId + '-' + text.fromNumber(revision) + '-' + text.fromNumber(sequence);
      const request = { requestId, revision, source: found.source };
      pending = request;
      status = 'unvalidated';
      afterPublication = {
        kind: 'request',
        generation,
        payload: { requestId, value: copyFieldValue(value), reason },
      };
      run.set(pendingPublication, requestId);
      return requestId;
    }
    const currentGeneration = runtimeGeneration;
    const expectedRevision = revision;
    publishFromRaw();
    if (
      runtimeActive &&
      runtimeGeneration === currentGeneration &&
      mounted &&
      revision === expectedRevision
    )
      emitResult();
    return null;
  };

  const getValidity = (): FieldValiditySnapshot =>
    runtimeActive ? copyValidity(currentContext) : copyValidity(EMPTY_VALIDITY);

  const getFormSnapshot = () => {
    refreshControlSync();
    const found = controlCache;
    return {
      value: typeof found !== 'undefined' ? copyFieldValue(found.snapshot.value) : null,
      active: typeof found !== 'undefined' && found.snapshot.active,
      implicitSubmit: typeof found !== 'undefined' && found.implicitSubmit,
      validity: getValidity(),
    };
  };

  const getStateValue = (key: StateKey): boolean => canonical[key];

  const resetControlValue = (): boolean => {
    refreshControlSync();
    if (!runtimeActive) return false;
    return runAction({ kind: 'reset' });
  };

  const resolveValidation = (requestId: string, result: FieldValidationResult): boolean => {
    refreshControlSync();
    publishFromRaw();
    if (
      !runtimeActive ||
      !mounted ||
      typeof pending === 'undefined' ||
      canonical.disabled ||
      pending.requestId !== requestId ||
      pending.revision !== revision ||
      typeof controlCache === 'undefined' ||
      pending.source !== controlCache.source ||
      controlCache.snapshot.composing
    )
      return false;
    const request = pending;
    const normalized = normalizeFieldValidationResult(result);
    if (typeof normalized === 'undefined') return false;
    publishFromRaw();
    if (
      !runtimeActive ||
      !mounted ||
      typeof pending === 'undefined' ||
      pending.requestId !== request.requestId ||
      canonical.disabled ||
      request.revision !== revision ||
      typeof controlCache === 'undefined' ||
      request.source !== controlCache.source ||
      controlCache.snapshot.composing
    )
      return false;
    pending = undefined;
    localInvalid = normalized.invalid;
    localErrors = normalized.invalid ? normalized.errors : [];
    flags = normalized.invalid ? ['customError'] : [];
    status = normalized.invalid ? 'invalid' : 'valid';
    const generation = runtimeGeneration;
    const expectedRevision = revision;
    publishFromRaw();
    if (
      runtimeActive &&
      runtimeGeneration === generation &&
      mounted &&
      revision === expectedRevision
    )
      emitResult();
    return true;
  };

  const cancelValidation = (): void => {
    invalidate();
    publishFromRaw();
  };

  const resetValidation = (): void => {
    invalidate();
    touched = false;
    localInvalid = false;
    localErrors = [];
    flags = [];
    status = 'unvalidated';
    publishFromRaw();
  };

  const focusControl = (options?: FocusRequestOptions): boolean => {
    refreshControlSync();
    publishFromRaw();
    if (!runtimeActive || !mounted || canonical.disabled || typeof controlCache === 'undefined')
      return false;
    return runAction(
      typeof options === 'undefined' ? { kind: 'focus' } : { kind: 'focus', options }
    );
  };

  const fieldNotify = (run: ActionContext, reason: string): void => {
    refreshControlSync();
    publishFromRaw();
    if (!runtimeActive || typeof controlCache === 'undefined' || canonical.disabled) return;
    if (reason === 'blur') {
      touched = true;
      publishFromRaw();
    }
    const mode = propsMirror.validationMode;
    if (
      (reason === 'blur' && mode === 'onBlur') ||
      ((reason === 'input' || reason === 'change' || reason === 'compositionend') &&
        mode === 'onChange')
    )
      validate(run, reason === 'blur' ? 'blur' : 'change');
  };

  def.expose.method(
    'validate',
    def.action<[FieldValidationReason?], string | null>('validate', validate)
  );
  def.expose.method('getValidity', def.action('getValidity', getValidity));
  def.expose.value('resolveValidation', resolveValidation);
  def.expose.method('cancelValidation', def.action('cancelValidation', cancelValidation));
  def.expose.method('resetValidation', def.action('resetValidation', resetValidation));
  def.expose.method(
    'focusControl',
    def.action<[FocusRequestOptions?], boolean>('focusControl', (_run, options) =>
      focusControl(options)
    )
  );
  def.expose.method('__fieldNotify', def.action<[string], void>('notifyField', fieldNotify));

  const syncFromContext = def.action('syncFieldContext', (run) => {
    const next = readContextDisabled(run);
    formDisabled = next.form;
    fieldsetDisabled = next.fieldset;
    refreshControlFrom(run);
    publishInAction(run);
  });
  const syncFromProps = def.action('syncFieldProps', (run) => {
    const next = readPropsFrom(run);
    const previous = propsMirror;
    propsMirror = next;
    const constraintsChanged =
      previous.minLength !== next.minLength ||
      previous.maxLength !== next.maxLength ||
      previous.externalValidation !== next.externalValidation;
    if (constraintsChanged) {
      localInvalid = false;
      localErrors = [];
      flags = [];
      status = 'unvalidated';
    }
    if (
      constraintsChanged ||
      previous.disabled !== next.disabled ||
      previous.readOnly !== next.readOnly ||
      previous.required !== next.required ||
      previous.validationMode !== next.validationMode ||
      previous.invalidProvided !== next.invalidProvided ||
      (next.invalidProvided && previous.invalidValue !== next.invalidValue) ||
      previous.errorsProvided !== next.errorsProvided ||
      (next.errorsProvided && !equals(previous.errorsValue, next.errorsValue))
    )
      invalidate();
    refreshControlFrom(run);
    publishInAction(run);
  });

  def.observe([formContext, fieldsetContext], syncFromContext);
  def.observe(
    [
      props.disabled,
      props.readOnly,
      props.required,
      props.minLength,
      props.maxLength,
      props.invalid,
      props.errors,
      props.defaultInvalid,
      props.defaultErrors,
      props.validationMode,
      props.externalValidation,
    ],
    syncFromProps
  );

  def.lifecycle.onCreated(
    def.action('fieldRootCreated', (run) => {
      runtimeActive = true;
      runtimeGeneration++;
      initialized = true;
      const rootParts = run.anatomy.order.partsOf(FIELD_FAMILY, 'root');
      if (rootParts.length === 1) {
        rootId = rootParts.at(0).id();
        const runFn = rootParts.at(0).getExpose<FieldRunner>('__fieldRun');
        if (typeof runFn === 'function') invokeRun = runFn;
      }
      propsMirror = readPropsFrom(run);
      const ctx = readContextDisabled(run);
      formDisabled = ctx.form;
      fieldsetDisabled = ctx.fieldset;
      localInvalid = propsMirror.defaultInvalid;
      localErrors = [...propsMirror.defaultErrors];
      if (localInvalid) {
        flags = ['customError'];
        status = 'invalid';
      }
      refreshControlFrom(run);
      publishInAction(run);
    })
  );
  def.lifecycle.onMounted(
    def.action('fieldRootMounted', (run) => {
      mounted = true;
      refreshControlFrom(run);
      publishInAction(run);
    })
  );
  def.lifecycle.onUpdated(
    def.action('fieldRootUpdated', (run) => {
      refreshControlFrom(run);
      publishInAction(run);
    })
  );
  def.lifecycle.onUnmounted(
    def.action('fieldRootUnmounted', (run) => {
      mounted = false;
      invalidate();
      refreshControlFrom(run);
      publishInAction(run);
    })
  );
  def.lifecycle.onBeforeDispose(
    def.action('fieldRootDispose', (run) => {
      mounted = false;
      invalidate();
      runtimeActive = false;
      runtimeGeneration++;
      controlCache = undefined;
      void run;
    })
  );

  const roles = ['control', 'label', 'description', 'error'] as const;
  for (let i = 0; i < roles.length; i++) {
    const role = roles[i]!;
    def.anatomy.subscribeParts(FIELD_FAMILY, role, (run) => {
      if (!runtimeActive) return;
      try {
        rejectFieldDuplicatesFrom(run, role);
        if (role === 'control') refreshControlFrom(run);
      } catch (error) {
        const code = (error as { code?: unknown })?.code;
        if (typeof code === 'string' && code === 'ANATOMY_CLAIM_INVALID') return;
        throw error;
      }
      publishInAction(run);
    });
  }

  return {
    invalid: invalidState,
    pending: pendingState,
    dirty: dirtyState,
    touched: touchedState,
    filled: filledState,
    focused: focusedState,
    disabled: disabledState,
    readOnly: readOnlyState,
    required: requiredState,
    render: (renderer: Renderer) => renderer.slot(),
    __syncRevision: syncRevisionState,
    __rawMethods: {
      isMounted: () => runtimeActive && mounted,
      resetValidation,
      getFormSnapshot,
      getStateValue,
      resetControlValue,
    },
  };
}

export interface FieldRootHookResult {
  readonly __syncRevision: StateHandle<number>;
  readonly __rawMethods: {
    isMounted(): boolean;
    getFormSnapshot(): {
      value: FieldValue;
      active: boolean;
      implicitSubmit: boolean;
      validity: FieldValiditySnapshot;
    };
    getStateValue(key: 'disabled'): boolean;
    resetValidation(): void;
    resetControlValue(): boolean;
  };
  readonly invalid: StateHandle<boolean>;
  readonly pending: StateHandle<boolean>;
  readonly dirty: StateHandle<boolean>;
  readonly touched: StateHandle<boolean>;
  readonly filled: StateHandle<boolean>;
  readonly focused: StateHandle<boolean>;
  readonly disabled: StateHandle<boolean>;
  readonly readOnly: StateHandle<boolean>;
  readonly required: StateHandle<boolean>;
  readonly render: (renderer: Renderer) => TemplateNode | null;
}

function setup(def: Definition) {
  return setupFieldRoot(def);
}

export const asFieldRoot: AsHook<FieldRootHookResult> = defineAsHook<FieldRootHookResult>({
  name: 'as-field-root',
  setup,
  projectHandle(captured) {
    return captured as unknown as FieldRootHookResult;
  },
});

export default definePrototype({
  name: 'base-field-root',
  setup() {
    return asFieldRoot().render;
  },
});
