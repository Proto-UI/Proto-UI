import {
  asAccessible,
  defineAsHook,
  definePrototype,
  type ActionContext,
  type AsHook,
  type ConsumedContext,
  type Definition,
  type Option,
  type StateHandle,
} from '@proto.ui/core/authoring';
import {
  FIELD_CONTEXT as AUTHORING_FIELD_CONTEXT,
  FIELD_FAMILY,
  type FieldFeedback,
} from './authoring';
import {
  copyFieldValue,
  fieldRootMethodFrom,
  normalizeFieldControlReport,
  rejectFieldDuplicatesFrom,
  type FieldControlSnapshot,
} from './shared';
import type {
  FieldControlBindingHandles,
  FieldControlBindingStates,
  FieldControlReport,
} from './types';

type FieldContextHandle = ConsumedContext<Option<FieldFeedback>>;

type Policy = { disabled: boolean; readOnly: boolean; required: boolean };
type Operation = { kind: 'report'; data: FieldControlReport } | { kind: 'policy'; data: Policy };
type Dispatch = (operation: Operation) => unknown;

type AuthoringBinding = {
  authoringState: { [K in keyof FieldControlBindingStates]: StateHandle<boolean> };
  fieldContext: FieldContextHandle;
  report(next: FieldControlReport, run?: ActionContext): boolean;
  setPolicy(next: Partial<Policy>, run?: ActionContext): boolean;
  readPolicy(run: ActionContext): Policy;
  resetText(): boolean;
  textSubmitEligible(): boolean;
};

// 原生 owner 直接读取 authoringState，外层 hook 的 state 由捕获阶段投影为借用句柄。
type ProjectedBinding = FieldControlBindingHandles & AuthoringBinding;

function setup(
  def: Definition,
  optional = false
): AuthoringBinding & {
  state: AuthoringBinding['authoringState'];
  __bindDispatch(dispatch: Dispatch): void;
} & AuthoringBinding['authoringState'] {
  def.anatomy.claim(FIELD_FAMILY, { role: 'control' });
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
  const context: FieldContextHandle = def.context.consumeOptional(AUTHORING_FIELD_CONTEXT);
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
  let report: Pick<FieldControlSnapshot, 'value' | 'initialValue' | 'focused' | 'composing'> = {
    value: null,
    initialValue: null,
    focused: false,
    composing: false,
  };
  let controlPolicy = { disabled: false, readOnly: false, required: false };
  let currentDisabled = false;
  let currentReadOnly = false;
  let lastProps = { disabled: false, readOnly: false, required: false };
  let syncRevision = 0;

  const sync = (run: ActionContext): boolean => {
    const revision = ++syncRevision;
    const parent = run.get(context);
    if (parent.kind === 'some') rejectFieldDuplicatesFrom(run, 'control');
    const ctx =
      parent.kind === 'some'
        ? parent.value
        : {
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
    run.set(fieldDisabled, nextDisabled);
    run.set(fieldReadOnly, nextReadOnly);
    run.set(fieldRequired, nextRequired);
    run.set(invalid, ctx.invalid);
    run.set(pending, ctx.pending);
    run.set(errorKey, ctx.invalid ? 'error' : '');
    return revision === syncRevision;
  };

  const notify = (run: ActionContext, reason: string) => {
    if (optional && run.get(context).kind === 'none') return;
    fieldRootMethodFrom(run, '__fieldNotify')?.(reason);
  };

  const snapshotLocal = (): FieldControlSnapshot => ({
    value: copyFieldValue(report.value),
    initialValue: copyFieldValue(report.initialValue),
    focused: report.focused,
    composing: report.composing,
    disabled: lastProps.disabled || controlPolicy.disabled,
    readOnly: lastProps.readOnly || controlPolicy.readOnly,
    required: lastProps.required || controlPolicy.required,
    active,
  });

  let invokeDispatch: Dispatch | undefined;
  let nativeReset: ((value: string) => boolean) | undefined;

  // action 队列为每次调用保存独立的数据快照，重入时也按提交顺序执行。
  const runRaw = (operation: Operation): boolean => {
    if (typeof invokeDispatch !== 'function') return false;
    const result = invokeDispatch(operation);
    if (typeof result === 'boolean') return result;
    const status = (result as { status?: unknown })?.status;
    return typeof status === 'string' && status === 'queued';
  };

  const performReport = (run: ActionContext, data: FieldControlReport): boolean => {
    // 缺省字段在执行时继承上一份报告，不读取原型链上的同名属性。
    const normalized = {
      initialValue: data.value,
      focused: report.focused,
      composing: report.composing,
      reason: 'sync',
      ...data,
    };
    const reason = normalized.reason;
    if (
      (currentDisabled || currentReadOnly) &&
      (reason === 'input' || reason === 'change' || reason === 'compositionend')
    ) {
      // Editing policy does not extend a composition that has already ended.
      // Retire only that lifecycle fact; keep the canonical value/baseline and
      // do not turn a rejected edit into automatic onChange validation.
      if (reason === 'compositionend' && !normalized.composing && report.composing) {
        report = { ...report, composing: false };
        notify(run, 'sync');
      }
      return false;
    }
    report = {
      value: copyFieldValue(normalized.value),
      initialValue: hasInitial ? report.initialValue : copyFieldValue(normalized.initialValue),
      focused: normalized.focused,
      // A Context sync can reenter while unmount notifications drain. Its old
      // editor fact cannot restart composition on an inactive control lease.
      composing: active && normalized.composing,
    };
    hasInitial = true;
    notify(run, reason);
    return true;
  };
  const reportField = (next: FieldControlReport, providedRun?: ActionContext): boolean => {
    const previous = report;
    const data = normalizeFieldControlReport(next);
    // 读取外部属性时可能重入，上一次报告不能覆盖更晚的值。
    if (typeof data === 'undefined' || !Object.is(previous, report)) return false;
    if (typeof providedRun !== 'undefined' && typeof providedRun.set === 'function')
      return performReport(providedRun, data);
    return runRaw({ kind: 'report', data });
  };

  const performSetPolicy = (run: ActionContext, data: Policy): boolean => {
    if (
      controlPolicy.disabled === data.disabled &&
      controlPolicy.readOnly === data.readOnly &&
      controlPolicy.required === data.required
    )
      return true;
    controlPolicy = data;
    if (sync(run)) notify(run, 'sync');
    return true;
  };
  const setPolicy = (next: Partial<Policy>, providedRun?: ActionContext): boolean => {
    if (typeof next !== 'object' || Object.is(next, null)) return false;
    const { disabled = false, readOnly = false, required = false } = next;
    if (
      typeof disabled !== 'boolean' ||
      typeof readOnly !== 'boolean' ||
      typeof required !== 'boolean'
    )
      return false;
    const data = { disabled, readOnly, required };
    if (typeof providedRun !== 'undefined' && typeof providedRun.set === 'function')
      return performSetPolicy(providedRun, data);
    return runRaw({ kind: 'policy', data });
  };

  const dispatch = def.action<[Operation], boolean>('__fieldDispatch', (run, operation) => {
    return operation.kind === 'report'
      ? performReport(run, operation.data)
      : performSetPolicy(run, operation.data);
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
      nativeReset = undefined;
      invokeDispatch = undefined;
      active = false;
      notify(run, 'sync');
    })
  );
  def.lifecycle.onCreated(
    def.action('bindFieldControlDispatch', (run) => {
      try {
        const index = run.anatomy.order.indexOfSelf(FIELD_FAMILY);
        if (index < 0) return;
        const part = run.anatomy.order.partsOf(FIELD_FAMILY, 'control').at(index);
        const fn = part.getExpose('__fieldDispatch');
        if (typeof fn === 'function') invokeDispatch = fn as Dispatch;
        const reset = part.getExpose('__fieldNativeReset');
        if (typeof reset === 'function') nativeReset = reset as (value: string) => boolean;
      } catch (error) {
        const code = (error as { code?: unknown })?.code;
        if (typeof code !== 'string' || code !== 'ANATOMY_CLAIM_INVALID') throw error;
      }
    })
  );
  const readPolicy = (run: ActionContext) => {
    const parent = run.get(context);
    return {
      disabled:
        (parent.kind === 'some' && parent.value.disabled) ||
        run.get(props.disabled) ||
        controlPolicy.disabled,
      readOnly:
        (parent.kind === 'some' && parent.value.readOnly) ||
        run.get(props.readOnly) ||
        controlPolicy.readOnly,
      required:
        (parent.kind === 'some' && parent.value.required) ||
        run.get(props.required) ||
        controlPolicy.required,
    };
  };
  return {
    state: { fieldDisabled, fieldReadOnly, fieldRequired, invalid, pending },
    authoringState: { fieldDisabled, fieldReadOnly, fieldRequired, invalid, pending },
    fieldContext: context,
    fieldDisabled,
    fieldReadOnly,
    fieldRequired,
    invalid,
    pending,
    report: reportField,
    setPolicy,
    readPolicy,
    resetText() {
      return (
        active &&
        typeof nativeReset === 'function' &&
        typeof report.initialValue === 'string' &&
        nativeReset(report.initialValue)
      );
    },
    textSubmitEligible() {
      return active && report.focused && !report.composing;
    },
    __bindDispatch(dispatchFn: Dispatch) {
      invokeDispatch = dispatchFn;
    },
  };
}

function project(captured: any, result: any = null): ProjectedBinding {
  const bind = () => {
    result?.__bindDispatch?.(captured.getMethod?.('__fieldDispatch'));
  };
  return {
    state: {
      fieldDisabled: captured.getState('fieldDisabled'),
      fieldReadOnly: captured.getState('fieldReadOnly'),
      fieldRequired: captured.getState('fieldRequired'),
      invalid: captured.getState('invalid'),
      pending: captured.getState('pending'),
    },
    getState: captured.getState,
    getMethod: captured.getMethod,
    getAsHookHandle: captured.getAsHookHandle,
    report: (next: FieldControlReport, run?: ActionContext) => {
      bind();
      return result.report(next, run);
    },
    setPolicy: (
      next: { disabled?: boolean; readOnly?: boolean; required?: boolean },
      run?: ActionContext
    ) => {
      bind();
      return result.setPolicy(next, run);
    },
    readPolicy: (run: ActionContext) => result.readPolicy(run),
    render: (renderer: { slot(): unknown }) => renderer.slot(),
  } as unknown as ProjectedBinding;
}

/** Generic atom: author explicitly bridges the control's canonical value and effective policy. */
export const asFieldControl: AsHook<ProjectedBinding> = defineAsHook<ProjectedBinding>({
  name: 'as-field-control',
  setup: (def) => setup(def, false) as unknown as ProjectedBinding,
  projectHandle: project,
});

/** The same canonical bridge with an optional parent Field; standalone controls retain their own policy. */
export const asOptionalFieldControl: AsHook<ProjectedBinding> = defineAsHook<ProjectedBinding>({
  name: 'as-optional-field-control',
  setup: (def) => setup(def, true) as unknown as ProjectedBinding,
  projectHandle: project,
});

export type { FieldControlBindingStates };

export default definePrototype({
  name: 'base-field-control-binding',
  setup() {
    asFieldControl();
    return (renderer) => renderer.slot();
  },
});
