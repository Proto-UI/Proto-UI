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
  normalizeFieldControlReport,
  rejectFieldDuplicates,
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
type Report = Pick<FieldControlSnapshot, 'value' | 'initialValue' | 'focused' | 'composing'> & {
  revision: number;
};
type ControlPorts = {
  __fieldDispatch(operation: Operation): unknown;
  __collectionReportRevision(): number;
};

function dispatchControl(ports: ControlPorts, operation: Operation): boolean {
  const result = ports.__fieldDispatch(operation);
  if (typeof result === 'boolean') return result;
  const status = (result as { status?: unknown })?.status;
  return typeof status === 'string' && (status === 'queued' || status === 'committed');
}

// 外部载荷先准入再进入动作快照。读取 getter 时的新报告优先。
function reportExternal(ports: ControlPorts, next: FieldControlReport): boolean {
  const previous = ports.__collectionReportRevision();
  const data = normalizeFieldControlReport(next);
  if (typeof data === 'undefined' || previous !== ports.__collectionReportRevision()) return false;
  return dispatchControl(ports, { kind: 'report', data });
}

function setExternalPolicy(ports: ControlPorts, next: Partial<Policy>): boolean {
  if (typeof next !== 'object' || Object.is(next, null)) return false;
  const { disabled = false, readOnly = false, required = false } = next;
  if (
    typeof disabled !== 'boolean' ||
    typeof readOnly !== 'boolean' ||
    typeof required !== 'boolean'
  )
    return false;
  return dispatchControl(ports, { kind: 'policy', data: { disabled, readOnly, required } });
}

type AuthoringBinding = {
  authoringState: { [K in keyof FieldControlBindingStates]: StateHandle<boolean> };
  fieldContext: FieldContextHandle;
  report(next: FieldControlReport, run: ActionContext): boolean;
  setPolicy(next: Partial<Policy>, run: ActionContext): boolean;
  readPolicy(run: ActionContext): Policy;
  resetText(run: ActionContext): boolean;
  textSubmitEligible(run: ActionContext): boolean;
};

// 原生 owner 直接读取 authoringState，外层 hook 的 state 由捕获阶段投影为借用句柄。
type ProjectedBinding = FieldControlBindingHandles & AuthoringBinding;

function setup(def: Definition): AuthoringBinding & {
  state: AuthoringBinding['authoringState'];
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

  const active = def.state.define<boolean>('__authoring_controlActive', {
    initialize: () => false,
  });
  const report = def.state.define<Report>('__authoring_controlReport', {
    initialize: () => ({
      value: null,
      initialValue: null,
      focused: false,
      composing: false,
      revision: 0,
    }),
  });
  const policy = def.state.define<Policy>('__authoring_controlPolicy', {
    initialize: () => ({ disabled: false, readOnly: false, required: false }),
  });
  const sync = (run: ActionContext) => {
    const parent = run.get(context);
    if (parent.kind === 'some' && run.anatomy.order.indexOfSelf(FIELD_FAMILY) >= 0)
      rejectFieldDuplicates('control', run.anatomy.order.partsOf(FIELD_FAMILY, 'control').length);
    const next = readPolicy(run);
    run.set(fieldDisabled, next.disabled);
    run.set(fieldReadOnly, next.readOnly);
    run.set(fieldRequired, next.required);
    const nextInvalid = parent.kind === 'some' && parent.value.invalid;
    run.set(invalid, nextInvalid);
    run.set(pending, parent.kind === 'some' && parent.value.pending);
    run.set(errorKey, nextInvalid ? 'error' : '');
  };
  const notification = def.state.define<{ sequence: number; reason: string }>(
    '__authoring_controlNotification',
    { initialize: () => ({ sequence: 0, reason: 'sync' }) }
  );
  const notify = (run: ActionContext, reason: string) => {
    if (run.get(context).kind === 'none') return;
    run.set(notification, { sequence: run.get(notification).sequence + 1, reason });
  };
  // 报告提交后再同步调用 Root，让它读取当前快照并保留订阅者异常的身份。
  def.observe(
    notification,
    def.action('notifyFieldRoot', (run) => {
      if (!run.get(active) || run.get(context).kind === 'none') return;
      // 父级可能在报告提交后同步退役。只在当前控件仍属于该域时读取 Root。
      if (run.anatomy.order.indexOfSelf(FIELD_FAMILY) < 0) return;
      const roots = run.anatomy.order.partsOf(FIELD_FAMILY, 'root');
      if (roots.length !== 1) return;
      roots.at(0).getExpose<(reason: string) => void>('__fieldNotify')?.(run.get(notification).reason);
    })
  );
  const snapshotLocal = (run: ActionContext): FieldControlSnapshot => {
    const current = run.get(report);
    const own = run.get(policy);
    return {
      value: copyFieldValue(current.value),
      initialValue: copyFieldValue(current.initialValue),
      focused: current.focused,
      composing: current.composing,
      disabled: run.get(props.disabled) || own.disabled,
      readOnly: run.get(props.readOnly) || own.readOnly,
      required: run.get(props.required) || own.required,
      active: run.get(active),
    };
  };
  const performReport = (run: ActionContext, data: FieldControlReport): boolean => {
    const current = run.get(report);
    const normalized = {
      initialValue: data.value,
      focused: current.focused,
      composing: current.composing,
      reason: 'sync',
      ...data,
    };
    const reason = normalized.reason;
    if (
      (run.get(fieldDisabled) || run.get(fieldReadOnly)) &&
      (reason === 'input' || reason === 'change' || reason === 'compositionend')
    ) {
      if (reason === 'compositionend' && !normalized.composing && current.composing) {
        run.set<Report>(report, {
          ...current,
          value: copyFieldValue(current.value),
          initialValue: copyFieldValue(current.initialValue),
          composing: false,
          revision: current.revision + 1,
        });
        notify(run, 'sync');
      }
      return false;
    }
    run.set<Report>(report, {
      value: data.value,
      initialValue:
        current.revision === 0 ? normalized.initialValue : copyFieldValue(current.initialValue),
      focused: normalized.focused,
      composing: run.get(active) && normalized.composing,
      revision: current.revision + 1,
    });
    notify(run, reason);
    return true;
  };
  const performSetPolicy = (run: ActionContext, data: Policy): boolean => {
    const current = run.get(policy);
    if (
      current.disabled === data.disabled &&
      current.readOnly === data.readOnly &&
      current.required === data.required
    )
      return true;
    run.set(policy, data);
    sync(run);
    notify(run, 'sync');
    return true;
  };
  const dispatch = def.action<[Operation], boolean>('__fieldDispatch', (run, operation) => {
    return operation.kind === 'report'
      ? performReport(run, operation.data)
      : performSetPolicy(run, operation.data);
  });
  def.expose.action('__fieldDispatch', dispatch);
  def.expose.method(
    '__collectionReportRevision',
    def.action('readReportRevision', (run) => run.get(report).revision)
  );
  def.expose.method('__fieldSnapshot', def.action('readFieldSnapshot', snapshotLocal));
  def.expose.value('reportField', function (this: ControlPorts, next: FieldControlReport) {
    return reportExternal(this, next);
  });
  def.expose.value('__fieldSetPolicy', function (this: ControlPorts, next: Partial<Policy>) {
    return setExternalPolicy(this, next);
  });
  const syncOnly = def.action('syncFieldControl', sync);
  const syncNotify = def.action('syncFieldControlNotify', (run) => {
    sync(run);
    notify(run, 'sync');
  });
  def.observe(context, syncOnly);
  def.lifecycle.onCreated(syncOnly);
  def.lifecycle.onMounted(
    def.action('mountedFieldControl', (run) => {
      run.set(active, true);
      sync(run);
      notify(run, 'sync');
    })
  );
  def.lifecycle.onUpdated(syncNotify);
  def.observe([props.disabled, props.readOnly, props.required], syncNotify);
  const retire = def.action('retireFieldControl', (run) => {
    run.set(active, false);
    const current = run.get(report);
    run.set<Report>(report, {
      ...current,
      value: copyFieldValue(current.value),
      initialValue: copyFieldValue(current.initialValue),
      focused: false,
      composing: false,
    });
    // 清理期间断开的域返回空集合，提交后再查询可能已经失去归属。
    if (run.get(context).kind === 'none') return;
    const roots = run.anatomy.order.partsOf(FIELD_FAMILY, 'root');
    if (roots.length === 1) roots.at(0).call('__fieldNotify', 'sync');
  });
  def.lifecycle.onUnmounted(retire);
  def.lifecycle.onBeforeDispose(retire);
  const readPolicy = (run: ActionContext) => {
    const parent = run.get(context);
    const controlPolicy = run.get(policy);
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
    report: (next, run) => performReport(run, next),
    setPolicy: (next, run) => {
      const { disabled = false, readOnly = false, required = false } = next;
      return performSetPolicy(run, { disabled, readOnly, required });
    },
    readPolicy,
    resetText(run) {
      const initial = run.get(report).initialValue;
      if (!run.get(active) || typeof initial !== 'string') return false;
      const index = run.anatomy.order.indexOfSelf(FIELD_FAMILY);
      if (index < 0) return false;
      const part = run.anatomy.order.partsOf(FIELD_FAMILY, 'control').at(index);
      const reset = part.getExpose<(value: string) => boolean>('__fieldNativeReset');
      return typeof reset === 'function' && reset(initial);
    },
    textSubmitEligible(run) {
      const current = run.get(report);
      return run.get(active) && current.focused && !current.composing;
    },
  };
}

function project(captured: any, result: any = null): ProjectedBinding {
  const ports: ControlPorts = {
    __fieldDispatch: (operation) => captured.getMethod('__fieldDispatch')(operation),
    __collectionReportRevision: () => captured.getMethod('__collectionReportRevision')(),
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
      return typeof run === 'undefined' ? reportExternal(ports, next) : result.report(next, run);
    },
    setPolicy: (
      next: { disabled?: boolean; readOnly?: boolean; required?: boolean },
      run?: ActionContext
    ) => {
      return typeof run === 'undefined'
        ? setExternalPolicy(ports, next)
        : result.setPolicy(next, run);
    },
    readPolicy: (run: ActionContext) => result.readPolicy(run),
    render: (renderer: { slot(): unknown }) => renderer.slot(),
  } as unknown as ProjectedBinding;
}

/** Generic atom: author explicitly bridges the control's canonical value and effective policy. */
export const asFieldControl: AsHook<ProjectedBinding> = defineAsHook<ProjectedBinding>({
  name: 'as-field-control',
  setup: (def) => setup(def) as unknown as ProjectedBinding,
  projectHandle: project,
});

/** The same canonical bridge with an optional parent Field; standalone controls retain their own policy. */
export const asOptionalFieldControl: AsHook<ProjectedBinding> = defineAsHook<ProjectedBinding>({
  name: 'as-optional-field-control',
  setup: (def) => setup(def) as unknown as ProjectedBinding,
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
