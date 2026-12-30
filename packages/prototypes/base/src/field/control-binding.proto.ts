import {
  asAccessible,
  defineAsHook,
  type ActionContext,
  type AsHook,
  type Definition,
  type Option,
  type StateHandle,
} from '@proto.ui/core/authoring';
import { FIELD_CONTEXT as AUTHORING_FIELD_CONTEXT, FIELD_FAMILY } from './authoring';
import {
  copyFieldValue,
  fieldRootMethodFrom,
  normalizeFieldControlReport,
  rejectFieldDuplicatesFrom,
  type FieldControlSnapshot,
} from './shared';
import type {
  FieldControlBindingProps,
  FieldControlBindingHandles,
  FieldControlBindingStates,
  FieldControlReport,
} from './types';

let controlSequence = 0;

type FieldContextValue = {
  disabled: boolean;
  readOnly: boolean;
  required: boolean;
  invalid: boolean;
  pending: boolean;
};

function setup(def: Definition, optional = false): Record<string, unknown> {
  def.anatomy.claim(FIELD_FAMILY, { role: 'control' });
  const lease = ++controlSequence;
  def.expose.value('__fieldLease', lease);
  const props = def.props.define({
    disabled: { type: 'boolean', default: false, empty: 'fallback' },
    readOnly: { type: 'boolean', default: false, empty: 'fallback' },
    required: { type: 'boolean', default: false, empty: 'fallback' },
  });
  const fieldDisabled = def.state.define<boolean>('fieldDisabled', { initialize: () => false });
  const fieldReadOnly = def.state.define<boolean>('fieldReadOnly', { initialize: () => false });
  const fieldRequired = def.state.define<boolean>('fieldRequired', { initialize: () => false });
  const invalid = def.state.define<boolean>('invalid', { initialize: () => false });
  const pending = def.state.define<boolean>('pending', { initialize: () => false });
  const errorKey = def.state.define<string>('fieldErrorKey', { initialize: () => '' });
  def.expose.state('fieldDisabled', fieldDisabled);
  def.expose.state('fieldReadOnly', fieldReadOnly);
  def.expose.state('fieldRequired', fieldRequired);
  def.expose.state('invalid', invalid);
  def.expose.state('pending', pending);
  const context = optional
    ? def.context.consumeOptional(AUTHORING_FIELD_CONTEXT as never)
    : def.context.consume(AUTHORING_FIELD_CONTEXT as never);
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

  let active = false;
  let hasInitial = false;
  let report: FieldControlReport = {
    value: null,
    initialValue: null,
    focused: false,
    composing: false,
  };
  let controlPolicy = { disabled: false, readOnly: false, required: false };
  let currentDisabled = false;
  let currentReadOnly = false;
  let currentRequired = false;
  let lastProps = { disabled: false, readOnly: false, required: false };
  let syncRevision = 0;

  const parentContext = (run: ActionContext): FieldContextValue | null => {
    if (optional) {
      const value = run.get(context as never) as Option<FieldContextValue>;
      return value.kind === 'some' ? value.value : null;
    }
    return run.get(context as never) as FieldContextValue;
  };

  const sync = (run: ActionContext): boolean => {
    const revision = ++syncRevision;
    const parent = parentContext(run);
    if (parent !== null) rejectFieldDuplicatesFrom(run, 'control');
    const ctx = parent ?? {
      disabled: false,
      readOnly: false,
      required: false,
      invalid: false,
      pending: false,
    };
    lastProps = {
      disabled: run.get(props.disabled),
      readOnly: run.get(props.readOnly),
      required: run.get(props.required),
    };
    const nextDisabled = ctx.disabled || lastProps.disabled || controlPolicy.disabled;
    const nextReadOnly = ctx.readOnly || lastProps.readOnly || controlPolicy.readOnly;
    const nextRequired = ctx.required || lastProps.required || controlPolicy.required;
    currentDisabled = nextDisabled;
    currentReadOnly = nextReadOnly;
    currentRequired = nextRequired;
    run.set(fieldDisabled, nextDisabled);
    run.set(fieldReadOnly, nextReadOnly);
    run.set(fieldRequired, nextRequired);
    run.set(invalid, ctx.invalid);
    run.set(pending, ctx.pending);
    run.set(errorKey, ctx.invalid ? 'error' : '');
    return revision === syncRevision;
  };

  const notify = (run: ActionContext, reason: string) => {
    if (optional && run.context.tryRead(AUTHORING_FIELD_CONTEXT as never) === null) return;
    fieldRootMethodFrom(run, '__fieldNotify')?.(reason);
  };

  const snapshotLocal = (): FieldControlSnapshot => ({
    value: copyFieldValue(report.value),
    initialValue: copyFieldValue(report.initialValue ?? null),
    focused: report.focused === true,
    composing: report.composing === true,
    disabled: lastProps.disabled || controlPolicy.disabled,
    readOnly: lastProps.readOnly || controlPolicy.readOnly,
    required: lastProps.required || controlPolicy.required,
    active,
  });

  let pendingOperation: ((run: ActionContext) => unknown) | undefined;
  let invokeDispatch: (() => unknown) | undefined;

  const runRaw = (operation: (run: ActionContext) => unknown): unknown => {
    if (!invokeDispatch) return undefined;
    const previous = pendingOperation;
    pendingOperation = operation;
    try {
      return invokeDispatch();
    } finally {
      if (pendingOperation === operation) pendingOperation = undefined;
      pendingOperation = previous;
    }
  };

  const performReport = (run: ActionContext, next: FieldControlReport): boolean => {
      const previousReport = report;
      const normalized = normalizeFieldControlReport(next);
      // An invalid/throwing payload leaves both current value and initial baseline
      // untouched. A reentrant newer report must not be overwritten by this one.
      if (normalized === undefined || report !== previousReport) return false;
      const reason = normalized.reason ?? 'sync';
      console.log('[dbg] report', reason, normalized.value, normalized.composing, 'ro', currentReadOnly, 'prev', report.value, report.composing);
      if (
        (currentDisabled || currentReadOnly) &&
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
          notify(run, 'sync');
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
      notify(run, reason);
      return true;
  };
  const reportField = (next: FieldControlReport, providedRun?: ActionContext): boolean => {
    if (providedRun && typeof (providedRun as { set?: unknown }).set === 'function')
      return performReport(providedRun, next);
    return runRaw((run) => performReport(run, next)) as boolean;
  };

  const performSetPolicy = (
    run: ActionContext,
    next: { disabled?: boolean; readOnly?: boolean; required?: boolean }
  ): boolean => {
      if (next === null || typeof next !== 'object') return false;
      const disabled = next.disabled ?? false;
      const readOnly = next.readOnly ?? false;
      const required = next.required ?? false;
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
      if (sync(run)) notify(run, 'sync');
      return true;
  };
  const setPolicy = (
    next: { disabled?: boolean; readOnly?: boolean; required?: boolean },
    providedRun?: ActionContext
  ): boolean => {
    if (providedRun && typeof (providedRun as { set?: unknown }).set === 'function')
      return performSetPolicy(providedRun, next);
    return runRaw((run) => performSetPolicy(run, next)) as boolean;
  };

  const dispatch = def.action('__fieldDispatch', (run): unknown => {
    const operation = pendingOperation;
    if (operation) {
      pendingOperation = undefined;
      return operation(run);
    }
    return snapshotLocal();
  });
  def.expose.action('__fieldDispatch', dispatch);
  def.expose.value('__fieldSnapshot', snapshotLocal);
  def.expose.value('reportField', reportField);
  def.expose.value('__fieldSetPolicy', setPolicy);

  const syncOnly = def.action('syncFieldControl', (run) => {
    sync(run);
  });
  const syncNotify = def.action('syncFieldControlNotify', (run) => {
    if (sync(run)) notify(run, 'sync');
  });
  def.observe(context, syncOnly);
  def.lifecycle.onCreated(syncOnly);
  def.lifecycle.onMounted(
    def.action('mountedFieldControl', (run) => {
      active = true;
      if (sync(run)) notify(run, 'sync');
    })
  );
  def.lifecycle.onUpdated(syncNotify);
  def.observe([props.disabled, props.readOnly, props.required], syncNotify);
  def.lifecycle.onUnmounted(
    def.action('unmountedFieldControl', (run) => {
      active = false;
      // Focus and IME belong to the retired view; keep only its canonical value/baseline.
      report = { ...report, focused: false, composing: false };
      notify(run, 'sync');
    })
  );
  def.lifecycle.onBeforeDispose(
    def.action('disposeFieldControl', (run) => {
      syncRevision++;
      active = false;
      notify(run, 'sync');
    })
  );
  def.lifecycle.onCreated(
    def.action('bindFieldControlDispatch', (run) => {
      if (invokeDispatch) return;
      try {
        const parts = run.anatomy.order.partsOf(FIELD_FAMILY, 'control');
        for (let i = 0; i < parts.length; i += 1) {
          const part = parts.at(i);
          if (part.getExpose('__fieldLease') !== lease) continue;
          const fn = part.getExpose('__fieldDispatch');
          if (typeof fn === 'function') invokeDispatch = fn as () => unknown;
          break;
        }
      } catch (error) {
        if ((error as { code?: string }).code !== 'ANATOMY_CLAIM_INVALID') throw error;
      }
    })
  );
  const readPolicy = (run: ActionContext) => {
    const parent = parentContext(run);
    return {
      disabled:
        (parent?.disabled ?? false) || run.get(props.disabled) || controlPolicy.disabled,
      readOnly:
        (parent?.readOnly ?? false) || run.get(props.readOnly) || controlPolicy.readOnly,
      required:
        (parent?.required ?? false) || run.get(props.required) || controlPolicy.required,
    };
  };
  return {
    state: { fieldDisabled, fieldReadOnly, fieldRequired, invalid, pending },
    fieldContext: context,
    fieldDisabled,
    fieldReadOnly,
    fieldRequired,
    invalid,
    pending,
    report: reportField,
    setPolicy,
    readPolicy,
    __bindDispatch(dispatchFn: () => unknown) {
      invokeDispatch = dispatchFn;
    },
  };
}

function project(captured: any, result: any): FieldControlBindingHandles {
  const state = (captured.stateHandles ?? result?.state) as Record<string, unknown>;
  result.__bindDispatch?.(captured.getMethod('__fieldDispatch'));
  const rawState = (result?.state ?? state) as Record<string, unknown>;
  return {
    state: {
      fieldDisabled: state.fieldDisabled,
      fieldReadOnly: state.fieldReadOnly,
      fieldRequired: state.fieldRequired,
      invalid: state.invalid,
      pending: state.pending,
    },
    authoringState: {
      fieldDisabled: rawState.fieldDisabled,
      fieldReadOnly: rawState.fieldReadOnly,
      fieldRequired: rawState.fieldRequired,
      invalid: rawState.invalid,
      pending: rawState.pending,
    },
    fieldContext: result.fieldContext,
    report: result.report,
    setPolicy: result.setPolicy,
    readPolicy: result.readPolicy,
  } as unknown as FieldControlBindingHandles;
}

/** Generic atom: author explicitly bridges the control's canonical value and effective policy. */
export const asFieldControl: AsHook<FieldControlBindingHandles> = defineAsHook<FieldControlBindingHandles>({
  name: 'as-field-control',
  setup: (def) => setup(def, false) as unknown as FieldControlBindingHandles,
  projectHandle(captured, result) {
    return project(captured, result);
  },
});

/** The same canonical bridge with an optional parent Field; standalone controls retain their own policy. */
export const asOptionalFieldControl: AsHook<FieldControlBindingHandles> =
  defineAsHook<FieldControlBindingHandles>({
    name: 'as-optional-field-control',
    setup: (def) => setup(def, true) as unknown as FieldControlBindingHandles,
    projectHandle(captured, result) {
      return project(captured, result);
    },
  });

export type { FieldControlBindingStates };
