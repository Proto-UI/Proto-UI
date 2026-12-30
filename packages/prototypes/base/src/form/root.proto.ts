import { definePrototype } from '@proto.ui/core';
import {
  asAccessible,
  defineAsHook,
  equals,
  list,
  type ActionContext,
  type AsHook,
  type Definition,
  type KeyFacts,
  type OrderedParts,
  type PartView,
  type Renderer,
  type StateHandle,
  type TemplateNode,
} from '@proto.ui/core/authoring';
import { FORM_CONTEXT, FORM_FAMILY, type FormFieldSnapshot } from './shared';
import type { FormValues } from './types';

type FormOp = (run: ActionContext) => unknown;
type FieldEntry = { part: PartView<{}>; snapshot: FormFieldSnapshot };
type Submission = { names: string[]; values: FormValues };

function setupFormRoot(def: Definition) {
  def.anatomy.claim(FORM_FAMILY, { role: 'root' });
  const props = def.props.define({
    disabled: { type: 'boolean', default: false, empty: 'fallback' },
    ariaLabel: { type: 'string', default: '', empty: 'fallback' },
  });
  const disabledState = def.state.define<boolean>('disabled', { initialize: () => false });
  const pendingState = def.state.define<boolean>('pending', { initialize: () => false });
  const submittedState = def.state.define<boolean>('submitted', { initialize: () => false });
  const implicitEligible = def.state.define<boolean>('__authoring_implicitEligible', {
    initialize: () => false,
  });
  const labelState = def.state.define<string>('label', { initialize: () => '' });
  def.expose.state('disabled', disabledState);
  def.expose.state('pending', pendingState);
  def.expose.state('submitted', submittedState);
  const submitEvent = def.expose.event<{ values: FormValues; submissionId: number }>('submit');
  const invalidEvent = def.expose.event<{ names: string[] }>('invalid');
  const resetEvent = def.expose.event<{}>('reset');
  const a = asAccessible();
  a.role('form');
  a.name(labelState);
  a.state('busy', pendingState);
  a.state('disabled', disabledState);
  def.context.provide(FORM_CONTEXT, (read) => ({
    disabled: read.get(disabledState),
    pending: read.get(pendingState),
    submitted: read.get(submittedState),
  }));

  let runtimeActive = false;
  let mounted = false;
  let viewEpoch = 0;
  let sequence = 0;
  let cancellation = 0;
  let waiting: { id: number; submission: Submission } | undefined;
  let validating = false;
  let disabledVal = false;
  let pendingVal = false;
  let submittedVal = false;
  let labelVal = '';
  let invokeRun: (() => unknown) | null = null;
  const opQueue: FormOp[] = [];
  const stageSignal = def.state.define<number>('__authoring_formStage', {
    initialize: () => 0,
  });
  const stageQueue: Array<(run: ActionContext) => void> = [];
  const stageDrain = def.action('formStageDrain', (run) => {
    const next = stageQueue.shift();
    if (next) next(run);
  });
  def.observe(stageSignal, stageDrain);
  const stage = (run: ActionContext, next: (run: ActionContext) => void) => {
    stageQueue.push(next);
    run.set(stageSignal, (run.get(stageSignal) as number) + 1);
  };

  const syncIntoRun = (run: ActionContext) => {
    run.set(disabledState, disabledVal);
    run.set(pendingState, pendingVal);
    run.set(submittedState, submittedVal);
    run.set(labelState, labelVal);
  };

  const runner = def.action('__formRun', (run) => {
    const op = opQueue.shift();
    if (!op) return undefined;
    return op(run);
  });
  def.expose.action('__formRun', runner);

  const runAction = (op: FormOp): { queued: boolean; value?: unknown } => {
    if (!invokeRun) return { queued: false, value: undefined };
    opQueue.push((run) => ({ __formResult: true, value: op(run) }));
    let result: any;
    try {
      result = invokeRun();
    } catch (error) {
      if (error instanceof Error && error.message === '[Authoring] expired action segment')
        return { queued: false };
      throw error;
    }
    if (result && result.__formResult) return { queued: false, value: result.value };
    if (result && result.status === 'queued') return { queued: true };
    if (result && result.status === 'effect-failed') {
      const errors = result.errors ?? [];
      if (errors.length === 1) throw errors[0];
      throw new AggregateError(errors, 'Form Root action failed.');
    }
    if (result && result.status === 'disposed') return { queued: false };
    if (result && typeof result === 'object' && result.status === 'committed')
      return { queued: false, value: result.value };
    return { queued: false, value: result };
  };

  const partsFrom = (run: ActionContext): OrderedParts<{}> | undefined => {
    try {
      return run.anatomy.order.partsOf(FORM_FAMILY, 'field');
    } catch (error) {
      const code = (error as { code?: unknown })?.code;
      if (typeof code === 'string' && code === 'ANATOMY_CLAIM_INVALID') return undefined;
      throw error;
    }
  };
  const read = (part: FieldEntry['part']): FormFieldSnapshot | undefined => {
    try {
      const fn = part.getExpose('__formField');
      return typeof fn === 'function' ? (fn as () => FormFieldSnapshot)() : undefined;
    } catch (error) {
      const code = (error as { code?: unknown })?.code;
      if (typeof code === 'string' && code === 'ANATOMY_CLAIM_INVALID') return undefined;
      throw error;
    }
  };
  const entriesFrom = (run: ActionContext): FieldEntry[] => {
    const parts = partsFrom(run);
    let entries: FieldEntry[] = [];
    if (typeof parts === 'undefined') return entries;
    for (let i = 0; i < parts.length; i++) {
      const part = parts.at(i);
      const snapshot = read(part);
      if (typeof snapshot !== 'undefined' && !snapshot.disabled)
        entries = [...entries, { part, snapshot }];
    }
    return entries;
  };
  // 只保存字段的读取函数。事件回调可以同步读取当前值，部件句柄不跨 action 保留。
  let fieldReaders: Array<() => FormFieldSnapshot> = [];
  const refreshFields = (run: ActionContext) => {
    const parts = partsFrom(run);
    let readers: Array<() => FormFieldSnapshot> = [];
    if (typeof parts !== 'undefined') {
      for (let i = 0; i < parts.length; i++) {
        const readField = parts.at(i).getExpose<() => FormFieldSnapshot>('__formField');
        if (typeof readField === 'function') readers = [...readers, readField];
      }
    }
    fieldReaders = readers;
    let eligible = false;
    for (let i = 0; i < readers.length; i++) {
      const field = readers[i]!();
      if (!field.disabled && field.available && field.implicitSubmit) {
        eligible = true;
        break;
      }
    }
    run.set(implicitEligible, eligible);
  };
  const submissionFrom = (snapshot: FormFieldSnapshot[]): Submission => {
    let names: string[] = [];
    const result: FormValues = Object.create(null);
    for (let i = 0; i < snapshot.length; i++) {
      const s = snapshot[i]!;
      if (s.name === '' || !s.available || s.disabled) continue;
      if (list.contains(names, s.name)) throw new Error('FORM_DUPLICATE_NAME: ' + s.name);
      names = list.append(names, s.name);
      Object.defineProperty(result, s.name, {
        value: s.value,
        enumerable: true,
        writable: true,
        configurable: true,
      });
    }
    return { names, values: result };
  };

  const cancelLocal = () => {
    cancellation++;
    waiting = undefined;
    pendingVal = false;
  };
  const finish = (run: ActionContext, afterCommit = stage) => {
    if (!runtimeActive || typeof waiting === 'undefined' || validating) return;
    const snapshot = entriesFrom(run);
    let validated: Submission;
    try {
      validated = submissionFrom(snapshot.map((entry) => entry.snapshot));
    } catch (error) {
      cancelLocal();
      syncIntoRun(run);
      throw error;
    }
    if (!equals(validated, waiting.submission)) {
      cancelLocal();
      syncIntoRun(run);
      return;
    }
    let invalidNames: string[] = [];
    let firstInvalid = -1;
    for (let i = 0; i < snapshot.length; i++) {
      const field = snapshot[i]!.snapshot;
      if (field.validity.pending) return;
      if (!field.available || field.validity.status !== 'valid' || field.validity.invalid) {
        if (firstInvalid < 0) firstInvalid = i;
        invalidNames = list.append(invalidNames, field.name);
      }
    }
    const id = waiting.id;
    const epoch = viewEpoch;
    const generation = cancellation;
    const invalidFocus =
      firstInvalid < 0
        ? undefined
        : snapshot[firstInvalid]!.part.getExpose<() => void>('focusControl');
    const ownsCompletion = () =>
      runtimeActive && viewEpoch === epoch && cancellation === generation && sequence === id;
    waiting = undefined;
    pendingVal = false;
    syncIntoRun(run);
    afterCommit(run, (r1) => {
      if (!ownsCompletion()) return;
      if (list.length(invalidNames) > 0) {
        r1.emit(invalidEvent, { names: invalidNames });
        afterCommit(r1, () => {
          if (ownsCompletion() && typeof invalidFocus === 'function') invalidFocus();
        });
        return;
      }
      submittedVal = true;
      syncIntoRun(r1);
      afterCommit(r1, (r2) => {
        if (!ownsCompletion()) return;
        r2.emit(submitEvent, {
          values: validated.values,
          submissionId: id,
        });
      });
    });
  };

  const requestSubmitIn = (run: ActionContext, afterCommit = stage): boolean => {
    if (!runtimeActive || !mounted || disabledVal) return false;
    const epoch = viewEpoch;
    const generation = cancellation + 1;
    let id = sequence;
    const isCurrent = () =>
      runtimeActive && viewEpoch === epoch && cancellation === generation && sequence === id;
    cancelLocal();
    syncIntoRun(run);
    // 先发布上次请求的取消，监听器可能在此期间替换本次请求或重新挂载。
    afterCommit(run, (next) => {
      if (!isCurrent()) return;
      submittedVal = false;
      id = ++sequence;
      const submission = submissionFrom(entriesFrom(next).map((entry) => entry.snapshot));
      waiting = { id, submission };
      pendingVal = true;
      syncIntoRun(next);
      afterCommit(next, validateFields);
    });
    function validateFields(r1: ActionContext) {
      if (!isCurrent()) return;
      validating = true;
      try {
        const parts = partsFrom(r1);
        for (let i = 0; typeof parts !== 'undefined' && i < parts.length; i++) {
          const part = parts.at(i);
          const snapshot = read(part);
          if (typeof snapshot !== 'undefined' && snapshot.disabled) continue;
          const validate = part.getExpose('validate');
          if (typeof validate === 'function') (validate as (reason: string) => void)('manual');
          if (!isCurrent()) return;
        }
      } catch (error) {
        if (isCurrent()) {
          cancelLocal();
          syncIntoRun(r1);
        }
        throw error;
      } finally {
        validating = false;
      }
      finish(r1, afterCommit);
    }
    return true;
  };

  const requestSubmit = (): boolean => {
    if (!mounted || disabledVal) return false;
    // 每次公开调用独立推进提交阶段，嵌套请求的通知须在监听器返回前完成。
    let accepted = false;
    let synchronous = true;
    const afterCommit: typeof stage = (run, action) => {
      if (synchronous) next = action;
      else stage(run, action);
    };
    let next: FormOp | undefined = (run) => {
      accepted = requestSubmitIn(run, afterCommit);
    };
    while (typeof next === 'function' && runtimeActive) {
      const current: FormOp = next;
      next = undefined;
      runAction(current);
    }
    synchronous = false;
    return accepted;
  };
  const cancelSubmit = (): void => {
    runAction((run) => {
      cancelLocal();
      syncIntoRun(run);
    });
  };
  const resetValidation = (): void => {
    runAction((run) => {
      const epoch = viewEpoch;
      const isCurrent = () => runtimeActive && viewEpoch === epoch;
      cancelLocal();
      syncIntoRun(run);
      if (!isCurrent()) return;
      const parts = partsFrom(run);
      for (let i = 0; typeof parts !== 'undefined' && i < parts.length; i++) {
        const part = parts.at(i);
        const reset = part.getExpose('resetValidation');
        if (typeof reset === 'function') (reset as () => void)();
        if (!isCurrent()) return;
      }
      submittedVal = false;
      syncIntoRun(run);
    });
  };
  const requestReset = (): boolean => {
    if (!runtimeActive) return false;
    const result = runAction((run) => {
      if (!runtimeActive) return false;
      const epoch = viewEpoch;
      const isCurrent = () => runtimeActive && viewEpoch === epoch;
      cancelLocal();
      syncIntoRun(run);
      if (!isCurrent()) return false;
      validating = true;
      let complete = true;
      try {
        const parts = partsFrom(run);
        for (let i = 0; typeof parts !== 'undefined' && i < parts.length; i++) {
          const part = parts.at(i);
          const reset = part.getExpose('__formReset');
          if (typeof reset !== 'function' || (reset as () => boolean)() !== true) complete = false;
          if (!isCurrent()) return false;
        }
      } finally {
        validating = false;
      }
      submittedVal = false;
      syncIntoRun(run);
      if (!isCurrent()) return false;
      run.emit(resetEvent, {});
      return complete;
    });
    return typeof result.value === 'boolean' && result.value;
  };
  const getValues = (): FormValues => {
    if (!runtimeActive) return Object.create(null) as FormValues;
    return submissionFrom(fieldReaders.map((getField) => getField())).values;
  };
  const fieldChanged = (): void => {
    if (!mounted || !runtimeActive) return;
    runAction((run) => {
      refreshFields(run);
      finish(run);
    });
  };

  const syncProps = def.action('syncFormProps', (run) => {
    disabledVal = run.get(props.disabled) === true;
    labelVal = run.get(props.ariaLabel);
    if (disabledVal) cancelLocal();
    syncIntoRun(run);
  });
  const created = def.action('formRootCreated', (run) => {
    runtimeActive = true;
    viewEpoch++;
    const rootParts = run.anatomy.order.partsOf(FORM_FAMILY, 'root');
    if (rootParts.length === 1) {
      const runFn = rootParts.at(0).getExpose('__formRun');
      if (typeof runFn === 'function') invokeRun = runFn as () => unknown;
    }
    disabledVal = run.get(props.disabled) === true;
    labelVal = run.get(props.ariaLabel);
    if (disabledVal) cancelLocal();
    syncIntoRun(run);
  });
  const mountedAction = def.action('formRootMounted', (run) => {
    viewEpoch++;
    mounted = true;
    runtimeActive = true;
    refreshFields(run);
    disabledVal = run.get(props.disabled) === true;
    labelVal = run.get(props.ariaLabel);
    if (disabledVal) cancelLocal();
    syncIntoRun(run);
  });
  const retireUnmounted = def.action('formRootUnmounted', (run) => {
    viewEpoch++;
    mounted = false;
    runtimeActive = false;
    fieldReaders = [];
    run.set(implicitEligible, false);
    cancelLocal();
    stageQueue.length = 0;
    syncIntoRun(run);
  });
  const retireDisposed = def.action('formRootDisposed', (run) => {
    viewEpoch++;
    mounted = false;
    fieldReaders = [];
    run.set(implicitEligible, false);
    cancelLocal();
    runtimeActive = false;
    stageQueue.length = 0;
    syncIntoRun(run);
  });
  const fieldsChanged = def.action('formFieldsChanged', (run) => {
    if (mounted) refreshFields(run);
    if (typeof waiting !== 'undefined') {
      cancelLocal();
      syncIntoRun(run);
    }
  });

  def.expose.value('__fieldChanged', fieldChanged);
  def.expose.value('getValues', getValues);
  def.expose.value('cancelSubmit', cancelSubmit);
  def.expose.value('requestSubmit', requestSubmit);
  def.expose.value('resetValidation', resetValidation);
  def.expose.value('requestReset', requestReset);

  const onKeyDown = def.action<[KeyFacts], void>('formKeyDown', (run, event) => {
    if (
      event.key !== 'Enter' ||
      event.repeat ||
      event.altKey ||
      event.ctrlKey ||
      event.metaKey ||
      event.shiftKey ||
      disabledVal
    )
      return;
    if (!run.get(implicitEligible)) return;
    requestSubmitIn(run);
  });
  def.event.onGlobal('key.down', onKeyDown, {
    preventDefault: (readState, event) =>
      readState.get(implicitEligible) &&
      !readState.get(disabledState) &&
      event.key === 'Enter' &&
      !event.repeat &&
      !event.altKey &&
      !event.ctrlKey &&
      !event.metaKey &&
      !event.shiftKey,
  });

  def.observe([props.disabled, props.ariaLabel], syncProps);
  def.lifecycle.onCreated(created);
  def.lifecycle.onMounted(mountedAction);
  def.lifecycle.onUnmounted(retireUnmounted);
  def.lifecycle.onBeforeDispose(retireDisposed);
  def.anatomy.subscribeParts(FORM_FAMILY, 'field', fieldsChanged);

  return {
    disabled: disabledState,
    pending: pendingState,
    submitted: submittedState,
    render: (renderer: Renderer) => renderer.slot(),
  };
}

type FormRootHookResult = {
  disabled: StateHandle<boolean>;
  pending: StateHandle<boolean>;
  submitted: StateHandle<boolean>;
  render: (renderer: Renderer) => TemplateNode | null;
};

export const asFormRoot: AsHook<FormRootHookResult> = defineAsHook<FormRootHookResult>({
  name: 'as-form-root',
  setup: setupFormRoot,
});

// 字段回调内的卸载和嵌套请求必须同步中止当前遍历。
export default definePrototype({
  name: 'base-form-root',
  modules: asFormRoot.modules,
  setup() {
    asFormRoot();
    return (renderer) => renderer.slot();
  },
});
