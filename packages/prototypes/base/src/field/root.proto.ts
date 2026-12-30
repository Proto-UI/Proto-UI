import { FORM_CONTEXT } from '../form/shared';
import { FIELDSET_CONTEXT } from '../fieldset/shared';
import {
  defineAsHook,
  definePrototype,
  type ActionContext,
  type AsHook,
  type Definition,
  type EventHandle,
  type Option,
  type ReadHandle,
  type Renderer,
  type StateHandle,
} from '@proto.ui/core/authoring';
import {
  FIELD_CONTEXT,
  FIELD_FAMILY,
  EMPTY_VALIDITY,
  copyFieldValue,
  copyValidity,
  isFilled,
  normalizeFieldValidationResult,
  rejectFieldDuplicatesFrom,
  type FieldContext,
} from './shared';
import type {
  FieldRootProps,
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
let rootSequence = 0;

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
  source: unknown;
  snapshot: {
    value: import('./types').FieldValue;
    initialValue: import('./types').FieldValue;
    focused: boolean;
    composing: boolean;
    disabled: boolean;
    readOnly: boolean;
    required: boolean;
    active: boolean;
  };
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

function sameStringList(a: readonly string[], b: readonly string[]): boolean {
  return a.length === b.length && a.every((item, index) => item === b[index]);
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
  const validationRequestEvent =
    def.expose.event<FieldValidationRequest>('validationRequest');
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

  const rootId = ++rootSequence;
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
  let source: unknown = null;
  let valueKey: string | null = null;
  let revision = 0;
  let sequence = 0;
  let pending: { requestId: string; revision: number; source: unknown } | null = null;
  let previousDisabled = false;
  let previousReadOnly = false;
  let previousComposing = false;
  let previousRequired: boolean | null = null;
  let publicationDepth = 0;
  let afterPublication: (() => void) | null = null;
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
  let lastSyncedContextJson = JSON.stringify(currentContext);
  let syncRevisionValue = 0;
  let propsMirror: PropMirror = { ...DEFAULT_PROPS };
  let formDisabled = false;
  let fieldsetDisabled = false;
  let controlCache: ControlInfo | null = null;
  let invokeRun: (() => unknown) | null = null;
  const opQueue: Array<(run: ActionContext) => unknown> = [];

  def.context.provide(FIELD_CONTEXT, () => currentContext);

  const formContext = def.context.consumeOptional(FORM_CONTEXT);
  const fieldsetContext = def.context.consumeOptional(FIELDSET_CONTEXT);

  const invalidate = () => {
    revision++;
    pending = null;
  };

  const refreshControlFrom = (run: ActionContext): ControlInfo | null => {
    try {
      const parts = run.anatomy.order.partsOf(FIELD_FAMILY, 'control');
      if (parts.length !== 1) {
        controlCache = null;
        return null;
      }
      const part = parts.at(0);
      const read = part.getExpose('__fieldSnapshot');
      if (typeof read !== 'function') {
        controlCache = null;
        return null;
      }
      const snapshot = (read as () => ControlInfo['snapshot'])();
      if (!snapshot?.active) {
        controlCache = null;
        return null;
      }
      const eligible = part.getExpose('__implicitSubmitEligible');
      const implicitSubmit = typeof eligible === 'function' && eligible() === true;
      const next = {
        source: part.getExpose('__fieldLease'),
        snapshot,
        implicitSubmit,
      };
      controlCache = next;
      return next;
    } catch (error) {
      if ((error as { code?: string }).code === 'ANATOMY_CLAIM_INVALID') {
        controlCache = null;
        return null;
      }
      throw error;
    }
  };

  const readPropsFrom = (run: ActionContext): PropMirror => {
    const invalid = run.get(props.invalid) as { kind: 'present' | 'omitted'; value?: boolean };
    const errors = run.get(props.errors) as {
      kind: 'present' | 'omitted';
      value?: readonly string[];
    };
    return {
      disabled: run.get(props.disabled),
      readOnly: run.get(props.readOnly),
      required: run.get(props.required),
      minLength: run.get(props.minLength),
      maxLength: run.get(props.maxLength),
      invalidProvided: invalid.kind === 'present',
      invalidValue: invalid.kind === 'present' ? !!invalid.value : false,
      errorsProvided: errors.kind === 'present',
      errorsValue: errors.kind === 'present' ? [...(errors.value ?? [])] : [],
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
      form: form.kind === 'some' && !!form.value?.disabled,
      fieldset: fieldset.kind === 'some' && !!fieldset.value?.disabled,
    };
  };

  const publishCurrent = (): void => {
    if (!runtimeActive || !initialized) return;
    const p = propsMirror;
    const found = controlCache;
    const snapshot = found?.snapshot;
    const nextSource = found?.source ?? null;
    const nextKey = snapshot ? JSON.stringify(snapshot.value) : null;
    const replaced = source !== nextSource;
    if (replaced || valueKey !== nextKey) {
      invalidate();
      source = nextSource;
      valueKey = nextKey;
      if (registeredOnce) {
        localInvalid = false;
        localErrors = [];
        flags = [];
        status = 'unvalidated';
      }
      if (snapshot) registeredOnce = true;
      if (replaced) touched = false;
    }
    const required = !!p.required || !!snapshot?.required;
    if (previousRequired !== null && required !== previousRequired) {
      invalidate();
      localInvalid = false;
      localErrors = [];
      flags = [];
      status = 'unvalidated';
    }
    previousRequired = required;
    const disabled =
      !!p.disabled || !!snapshot?.disabled || fieldsetDisabled || formDisabled;
    const readOnly = !!p.readOnly || !!snapshot?.readOnly;
    if (previousDisabled !== disabled || previousReadOnly !== readOnly) invalidate();
    if (!previousComposing && snapshot?.composing) invalidate();
    previousComposing = !!snapshot?.composing;
    previousDisabled = disabled;
    previousReadOnly = readOnly;
    const controlled = p.invalidProvided;
    const invalid = controlled ? p.invalidValue : localInvalid;
    const errors = controlled
      ? p.errorsProvided
        ? [...p.errorsValue]
        : []
      : [...localErrors];
    const activeFlags: FieldValidityFlag[] = controlled
      ? invalid
        ? ['customError']
        : []
      : [...flags];
    const next: FieldContext = {
      status: controlled ? (invalid ? 'invalid' : 'valid') : status,
      invalid,
      errors,
      flags: activeFlags,
      errorMessage: errors.join(' ') || activeFlags.map((flag) => messages[flag]).join(' '),
      pending: pending !== null,
      touched,
      dirty:
        !!snapshot && JSON.stringify(snapshot.value) !== JSON.stringify(snapshot.initialValue),
      filled: !!snapshot && isFilled(snapshot.value),
      focused: !!snapshot?.focused,
      disabled,
      readOnly,
      required,
      minLength: p.minLength ?? -1,
      maxLength: p.maxLength ?? -1,
    };
    if (next.pending && next.status === 'valid') next.status = 'unvalidated';
    if (!snapshot) {
      next.pending = false;
      next.focused = false;
      next.status = 'unvalidated';
    }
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
    for (const key of stateKeys) run.set(states[key], canonical[key]);
    const contextJson = JSON.stringify(currentContext);
    if (contextJson !== lastSyncedContextJson) {
      lastSyncedContextJson = contextJson;
      syncRevisionValue++;
      run.set(syncRevisionState, syncRevisionValue);
    }
  };

  const runner = def.action('__fieldRun', (run) => {
    const op = opQueue.shift();
    if (!op) return undefined;
    return op(run);
  });
  def.expose.action('__fieldRun', runner);

  const runAction = (
    op: (run: ActionContext) => unknown
  ): { queued: boolean; value?: unknown } => {
    if (!invokeRun) return { queued: true };
    opQueue.push(op);
    let result: any;
    try {
      result = invokeRun();
    } catch (error) {
      if (error instanceof Error && error.message === '[Authoring] expired action segment')
        return { queued: false };
      throw error;
    }
    if (result && result.status === 'queued') return { queued: true };
    if (result && result.status === 'effect-failed') {
      const errors = result.errors ?? [];
      if (errors.length === 1) throw errors[0];
      throw new AggregateError(errors, 'Field Root action failed.');
    }
    if (result && result.status === 'disposed') return { queued: false };
    if (result && typeof result === 'object' && result.status === 'committed')
      return { queued: false, value: result.value };
    return { queued: false, value: result };
  };

  const refreshControlSync = (): void => {
    runAction((run) => {
      refreshControlFrom(run);
    });
  };

  const scheduleEmit = (
    guard: () => boolean,
    emit: (run: ActionContext) => void
  ): void => {
    runAction((run) => {
      if (!guard()) return;
      emit(run);
    });
  };

  const publishInAction = (run: ActionContext): void => {
    publishCurrent();
    syncIntoRun(run);
  };

  const publishFromRaw = (): void => {
    publicationDepth++;
    try {
      publishCurrent();
      runAction((run) => {
        syncIntoRun(run);
      });
    } finally {
      publicationDepth--;
      if (publicationDepth === 0) {
        const notify = afterPublication;
        afterPublication = null;
        notify?.();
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
    scheduleEmit(
      () => runtimeActive,
      (run) => {
        run.emit(validityChangeEvent, payload);
      }
    );
  };

  const validate = (reason: FieldValidationReason = 'manual'): string | null => {
    refreshControlSync();
    publishFromRaw();
    if (!runtimeActive || !mounted) return null;
    const found = controlCache;
    const p = propsMirror;
    if (!found || canonical.disabled || found.snapshot.composing) return null;
    if (reason !== 'blur' && reason !== 'change' && reason !== 'manual') return null;
    invalidate();
    const value = found.snapshot.value;
    flags = [];
    if (canonical.required && !isFilled(value)) flags.push('valueMissing');
    if (typeof value === 'string' && value.length > 0) {
      if ((p.minLength ?? -1) >= 0 && value.length < p.minLength) flags.push('tooShort');
      if ((p.maxLength ?? -1) >= 0 && value.length > p.maxLength) flags.push('tooLong');
    }
    localInvalid = flags.length > 0;
    localErrors = [];
    status = localInvalid ? 'invalid' : 'valid';
    if (!localInvalid && p.externalValidation) {
      const generation = runtimeGeneration;
      const requestId = 'field-' + rootId + '-' + revision + '-' + ++sequence;
      const request = { requestId, revision, source: found.source };
      pending = request;
      status = 'unvalidated';
      const emit = () => {
        scheduleEmit(
          () => runtimeActive && runtimeGeneration === generation && pending === request,
          (run) => {
            run.emit(validationRequestEvent, {
              requestId,
              value: copyFieldValue(value),
              reason,
            });
          }
        );
      };
      afterPublication = emit;
      publishFromRaw();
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
      value: found ? copyFieldValue(found.snapshot.value) : null,
      active: !!found && found.snapshot.active,
      implicitSubmit: !!found && found.implicitSubmit,
      validity: getValidity(),
    };
  };

  const getStateValue = (key: StateKey): boolean => canonical[key];

  const resetControlValue = (): boolean => {
    refreshControlSync();
    if (!runtimeActive) return false;
    const result = runAction((run) => {
      const parts = run.anatomy.order.partsOf(FIELD_FAMILY, 'control');
      const reset = parts.length > 0 ? parts.at(0).getExpose('resetValue') : undefined;
      if (typeof reset !== 'function') return false;
      (reset as () => void)();
      return true;
    });
    return result.value === true;
  };

  const resolveValidation = (requestId: string, result: FieldValidationResult): boolean => {
    refreshControlSync();
    publishFromRaw();
    if (
      !runtimeActive ||
      !mounted ||
      !pending ||
      canonical.disabled ||
      pending.requestId !== requestId ||
      pending.revision !== revision ||
      pending.source !== controlCache?.source ||
      controlCache?.snapshot.composing
    )
      return false;
    const request = pending;
    const normalized = normalizeFieldValidationResult(result);
    if (!normalized) return false;
    publishFromRaw();
    if (
      !runtimeActive ||
      !mounted ||
      pending !== request ||
      canonical.disabled ||
      request.revision !== revision ||
      request.source !== controlCache?.source ||
      controlCache?.snapshot.composing
    )
      return false;
    pending = null;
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

  const focusControl = (options?: unknown): boolean => {
    refreshControlSync();
    publishFromRaw();
    if (!runtimeActive || !mounted || canonical.disabled || !controlCache) return false;
    const result = runAction((run) => {
      const parts = run.anatomy.order.partsOf(FIELD_FAMILY, 'control');
      if (parts.length !== 1) return false;
      const focus = parts.at(0).getExpose('focusSelf');
      if (typeof focus !== 'function') return false;
      if (options === undefined) (focus as () => void)();
      else (focus as (opts: unknown) => void)(options);
      return true;
    });
    return result.value === true;
  };

  const fieldNotify = (reason: string): void => {
    refreshControlSync();
    publishFromRaw();
    if (!runtimeActive || !controlCache || canonical.disabled) return;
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
      validate(reason === 'blur' ? 'blur' : 'change');
  };

  def.expose.value('validate', validate);
  def.expose.value('getValidity', getValidity);
  def.expose.value('resolveValidation', resolveValidation);
  def.expose.value('cancelValidation', cancelValidation);
  def.expose.value('resetValidation', resetValidation);
  def.expose.value('focusControl', focusControl);
  def.expose.value('__fieldNotify', fieldNotify);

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
    const changed: string[] = [];
    if (previous.disabled !== next.disabled) changed.push('disabled');
    if (previous.readOnly !== next.readOnly) changed.push('readOnly');
    if (previous.required !== next.required) changed.push('required');
    if (previous.minLength !== next.minLength) changed.push('minLength');
    if (previous.maxLength !== next.maxLength) changed.push('maxLength');
    if (
      previous.invalidProvided !== next.invalidProvided ||
      (next.invalidProvided && previous.invalidValue !== next.invalidValue)
    )
      changed.push('invalid');
    if (
      previous.errorsProvided !== next.errorsProvided ||
      (next.errorsProvided && !sameStringList(previous.errorsValue, next.errorsValue))
    )
      changed.push('errors');
    if (previous.defaultInvalid !== next.defaultInvalid) changed.push('defaultInvalid');
    if (!sameStringList(previous.defaultErrors, next.defaultErrors)) changed.push('defaultErrors');
    if (previous.validationMode !== next.validationMode) changed.push('validationMode');
    if (previous.externalValidation !== next.externalValidation)
      changed.push('externalValidation');
    if (
      changed.some(
        (key) => key === 'minLength' || key === 'maxLength' || key === 'externalValidation'
      )
    ) {
      localInvalid = false;
      localErrors = [];
      flags = [];
      status = 'unvalidated';
    }
    if (changed.some((key) => key !== 'defaultInvalid' && key !== 'defaultErrors')) invalidate();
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
        const runFn = rootParts.at(0).getExpose('__fieldRun');
        if (typeof runFn === 'function') invokeRun = runFn as () => unknown;
      }
      propsMirror = readPropsFrom(run);
      const ctx = readContextDisabled(run);
      formDisabled = ctx.form;
      fieldsetDisabled = ctx.fieldset;
      localInvalid = propsMirror.defaultInvalid ?? false;
      localErrors = [...(propsMirror.defaultErrors ?? [])];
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
      controlCache = null;
      void run;
    })
  );

  for (const role of ['control', 'label', 'description', 'error'] as const) {
    def.anatomy.subscribeParts(FIELD_FAMILY, role, (run) => {
      if (!runtimeActive) return;
      try {
        rejectFieldDuplicatesFrom(run, role);
        if (role === 'control') refreshControlFrom(run);
      } catch (error) {
        if ((error as { code?: string }).code === 'ANATOMY_CLAIM_INVALID') return;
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
    render: (renderer: { slot(): unknown }) => renderer.slot(),
    __rawMethods: {
      validate,
      getValidity,
      resolveValidation,
      cancelValidation,
      resetValidation,
      focusControl,
      __fieldNotify: fieldNotify,
      getFormSnapshot,
      getStateValue,
      resetControlValue,
    },
  };
}

export interface FieldRootHookResult {
  readonly invalid: StateHandle<boolean>;
  readonly pending: StateHandle<boolean>;
  readonly dirty: StateHandle<boolean>;
  readonly touched: StateHandle<boolean>;
  readonly filled: StateHandle<boolean>;
  readonly focused: StateHandle<boolean>;
  readonly disabled: StateHandle<boolean>;
  readonly readOnly: StateHandle<boolean>;
  readonly required: StateHandle<boolean>;
  readonly render: (renderer: Renderer) => unknown;
}

function setup(def: Definition) {
  return setupFieldRoot(def);
}

export const asFieldRoot: AsHook<FieldRootHookResult> = defineAsHook<FieldRootHookResult>({
  name: 'as-field-root',
  setup,
  projectHandle(
    captured,
    result: { __rawMethods?: Record<string, unknown> } | null = null
  ) {
    return {
      stateHandles: captured.stateHandles,
      getState: captured.getState,
      getMethod: (key: string) =>
        captured.getMethod?.(key) ??
        (result?.__rawMethods as Record<string, unknown> | undefined)?.[key],
      getAsHookHandle: captured.getAsHookHandle,
      render: (renderer: Renderer) => renderer.slot(),
    } as FieldRootHookResult;
  },
});

export default definePrototype({
  name: 'base-field-root',
  setup(def) {
    const result = setupFieldRoot(def);
    return result.render;
  },
});
