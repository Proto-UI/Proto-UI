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
import { invokeRootAction, type RootRunner } from './method';

type FormOperation =
  | { kind: 'submit' | 'cancel' | 'resetValidation' | 'reset' | 'changed' }
  | { kind: 'advance'; generation: number };
type SubmissionStage =
  | { kind: 'idle' }
  | { kind: 'begin' }
  | { kind: 'validate' | 'waiting'; id: number; submission: StoredSubmission }
  | { kind: 'ready'; id: number; values: StoredValues }
  | { kind: 'submit'; id: number; values: StoredValues }
  | { kind: 'invalid'; names: readonly string[]; target: string }
  | { kind: 'focus'; target: string };

type FieldEntry = { part: PartView<{}>; snapshot: FormFieldSnapshot };
type StoredValues = Record<string, Readonly<FormValues[string]>>;
type StoredSubmission = { names: readonly string[]; values: StoredValues };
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
  const submitEvent = def.expose.event<{ values: StoredValues; submissionId: number }>('submit');
  const invalidEvent = def.expose.event<{ names: readonly string[] }>('invalid');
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

  const mounted = def.state.define<boolean>('__authoring_formMounted', { initialize: () => false });
  // 创建后首次挂载前允许 reset。退役后即使同一实例重新挂载，旧遍历也必须停止。
  const epoch = def.state.define<number>('__authoring_formEpoch', { initialize: () => 0 });
  def.expose.query('__formEpoch', (read) => read.get(epoch));
  const sequence = def.state.define<number>('__authoring_formSequence', { initialize: () => 0 });
  const stage = def.state.define<{
    generation: number;
    automatic: boolean;
    step: SubmissionStage;
  }>('__authoring_formStage', {
    initialize: () => ({ generation: 0, automatic: false, step: { kind: 'idle' } }),
  });
  const rootFrom = (run: ActionContext) => {
    const roots = run.anatomy.order.partsOf(FORM_FAMILY, 'root');
    return roots.length === 1 ? roots.at(0) : undefined;
  };
  const runAction = (run: ActionContext, operation: FormOperation): boolean | number => {
    const invoke = rootFrom(run)?.getExpose<RootRunner<FormOperation, boolean | number>>('__formRun');
    return invokeRootAction(invoke, operation);
  };
  const ownView = (run: ActionContext) => {
    const current = rootFrom(run)?.getExpose<() => number | undefined>('__formEpoch');
    const generation = run.get(epoch);
    return () => {
      const latest = current?.();
      return typeof latest === 'number' && latest === generation;
    };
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
  const refreshFields = (run: ActionContext) => {
    const parts = partsFrom(run);
    let eligible = false;
    for (let i = 0; typeof parts !== 'undefined' && i < parts.length; i++) {
      const field = read(parts.at(i));
      if (
        typeof field !== 'undefined' &&
        !field.disabled &&
        field.available &&
        field.implicitSubmit
      ) {
        eligible = true;
        break;
      }
    }
    run.set(implicitEligible, eligible);
  };
  const submissionFrom = (snapshot: FormFieldSnapshot[]): Submission => {
    let names: string[] = [];
    let result: FormValues = { __proto__: null };
    for (let i = 0; i < snapshot.length; i++) {
      const s = snapshot[i]!;
      if (s.name === '' || !s.available || s.disabled) continue;
      if (list.contains(names, s.name)) throw new Error('FORM_DUPLICATE_NAME: ' + s.name);
      names = list.append(names, s.name);
      // 字面量指定空原型，计算属性始终写入自有数据，包括名为 __proto__ 的字段。
      result = { __proto__: null, ...result, [s.name]: s.value };
    }
    return { names, values: result };
  };

  const cancel = (run: ActionContext) => {
    const generation = run.get(stage).generation + 1;
    run.set(stage, { generation, automatic: false, step: { kind: 'idle' } });
    run.set(pendingState, false);
  };
  const beginSubmission = (run: ActionContext, automatic: boolean): number | false => {
    if (!run.get(mounted) || run.get(disabledState)) return false;
    const generation = run.get(stage).generation + 1;
    run.set(pendingState, false);
    run.set(stage, { generation, automatic, step: { kind: 'begin' } });
    return generation;
  };
  const isCurrent = (run: ActionContext, generation: number): boolean =>
    generation === run.get(stage).generation;
  const finish = (
    run: ActionContext,
    generation: number,
    automatic: boolean,
    id: number,
    submission: StoredSubmission
  ): boolean => {
    const owned = ownView(run);
    const entries = entriesFrom(run);
    const validated = submissionFrom(entries.map((entry) => entry.snapshot));
    if (!owned() || !isCurrent(run, generation)) return false;
    if (!equals<StoredSubmission>(validated, submission)) {
      cancel(run);
      return false;
    }
    let names: string[] = [];
    let target = '';
    for (let i = 0; i < entries.length; i++) {
      const entry = entries[i]!;
      const field = entry.snapshot;
      if (field.validity.pending) {
        run.set(stage, { generation, automatic: false, step: { kind: 'waiting', id, submission } });
        return false;
      }
      if (!field.available || field.validity.status !== 'valid' || field.validity.invalid) {
        if (names.length === 0) target = entry.part.id();
        names = list.append(names, field.name);
      }
    }
    run.set(pendingState, false);
    const step: SubmissionStage =
      names.length > 0
        ? { kind: 'invalid', names, target }
        : { kind: 'ready', id, values: validated.values };
    run.set(stage, { generation, automatic, step });
    return true;
  };
  const advance = (run: ActionContext, generation: number): boolean => {
    if (!run.get(mounted)) return false;
    const current = run.get(stage);
    if (current.generation !== generation) return false;
    const owned = ownView(run);
    const { step, automatic } = current;
    if (step.kind === 'begin') {
      const id = run.get(sequence) + 1;
      const submission = submissionFrom(entriesFrom(run).map((entry) => entry.snapshot));
      if (!owned() || !isCurrent(run, generation)) return false;
      run.set(sequence, id);
      run.set(submittedState, false);
      run.set(pendingState, true);
      run.set(stage, { generation, automatic, step: { kind: 'validate', id, submission } });
      return true;
    }
    if (step.kind === 'validate') {
      try {
        const parts = partsFrom(run);
        for (let i = 0; typeof parts !== 'undefined' && i < parts.length; i++) {
          const part = parts.at(i);
          const snapshot = read(part);
          if (typeof snapshot !== 'undefined' && snapshot.disabled) continue;
          const validate = part.getExpose<(reason: string) => void>('validate');
          if (typeof validate === 'function') validate('manual');
          if (!owned() || !isCurrent(run, generation)) return false;
        }
        return finish(run, generation, automatic, step.id, step.submission);
      } catch (error) {
        if (owned() && isCurrent(run, generation)) runAction(run, { kind: 'cancel' });
        throw error;
      }
    }
    if (step.kind === 'ready') {
      run.set(submittedState, true);
      run.set(stage, {
        generation,
        automatic,
        step: { kind: 'submit', id: step.id, values: step.values },
      });
      return true;
    }
    if (step.kind === 'invalid') {
      run.set(stage, { generation, automatic, step: { kind: 'focus', target: step.target } });
      run.emit(invalidEvent, { names: step.names });
      return true;
    }
    if (step.kind === 'submit' || step.kind === 'focus') {
      run.set(stage, { generation, automatic: false, step: { kind: 'idle' } });
      if (step.kind === 'submit') {
        run.emit(submitEvent, { values: step.values, submissionId: step.id });
      } else {
        const parts = partsFrom(run);
        for (let i = 0; typeof parts !== 'undefined' && i < parts.length; i++) {
          const part = parts.at(i);
          if (part.id() !== step.target) continue;
          const focus = part.getExpose<() => void>('focusControl');
          if (typeof focus === 'function') focus();
          break;
        }
      }
    }
    return false;
  };
  def.observe(
    stage,
    def.action('advanceFormSubmission', (run) => {
      const current = run.get(stage);
      if (current.automatic) advance(run, current.generation);
    })
  );
  const runner = def.action<[FormOperation], boolean | number>('__formRun', (run, operation) => {
    if (!run.get(mounted) && run.get(epoch) !== 0) return false;
    if (operation.kind === 'submit') return beginSubmission(run, false);
    if (operation.kind === 'advance') return advance(run, operation.generation);
    if (operation.kind === 'changed') {
      if (!run.get(mounted)) return false;
      refreshFields(run);
      const current = run.get(stage);
      if (current.step.kind === 'waiting') {
        const owned = ownView(run);
        try {
          finish(run, current.generation, true, current.step.id, current.step.submission);
        } catch (error) {
          if (owned() && isCurrent(run, current.generation)) runAction(run, { kind: 'cancel' });
          throw error;
        }
      }
      return true;
    }
    cancel(run);
    if (operation.kind === 'cancel') return true;
    const owned = ownView(run);
    let complete = true;
    const parts = partsFrom(run);
    for (let i = 0; typeof parts !== 'undefined' && i < parts.length; i++) {
      const part = parts.at(i);
      if (operation.kind === 'reset') {
        const reset = part.getExpose<() => boolean>('__formReset');
        if (typeof reset !== 'function' || !reset()) complete = false;
      } else {
        const reset = part.getExpose<() => void>('resetValidation');
        if (typeof reset === 'function') reset();
      }
      if (!owned()) return false;
    }
    run.set(submittedState, false);
    if (operation.kind === 'reset') run.emit(resetEvent, {});
    return complete;
  });
  def.expose.action('__formRun', runner, { legacyRequest: true });
  const requestSubmit = def.action<[], boolean>('requestSubmit', (run) => {
    if (!run.get(mounted)) return false;
    const owned = ownView(run);
    const generation = runAction(run, { kind: 'submit' });
    if (typeof generation !== 'number') return false;
    // 嵌套请求在监听器返回前完成。旧请求只推进属于自己的阶段。
    while (owned()) {
      const advanced = runAction(run, { kind: 'advance', generation });
      if (typeof advanced !== 'boolean' || !advanced) break;
    }
    return true;
  });
  const fieldChanged = def.action('formFieldChanged', (run) => {
    if (run.get(mounted)) runAction(run, { kind: 'changed' });
  });
  const getValues = def.action('getValues', (run): FormValues => {
    const fields = run.get(mounted) ? entriesFrom(run) : [];
    return submissionFrom(fields.map((entry) => entry.snapshot)).values;
  });
  const cancelSubmit = def.action('cancelSubmit', (run) => {
    runAction(run, { kind: 'cancel' });
  });
  const resetValidation = def.action('resetValidation', (run) => {
    runAction(run, { kind: 'resetValidation' });
  });
  const requestReset = def.action<[], boolean>('requestReset', (run) => {
    if (!run.get(mounted) && run.get(epoch) !== 0) return false;
    const result = runAction(run, { kind: 'reset' });
    return typeof result === 'boolean' && result;
  });
  const sync = (run: ActionContext) => {
    const disabled = run.get(props.disabled);
    run.set(disabledState, disabled);
    run.set(labelState, run.get(props.ariaLabel));
    if (disabled) cancel(run);
  };
  const syncProps = def.action('syncFormProps', sync);
  const created = def.action('formRootCreated', sync);
  const mountedAction = def.action('formRootMounted', (run) => {
    run.set(mounted, true);
    run.set(epoch, run.get(epoch) + 1);
    refreshFields(run);
    sync(run);
  });
  const retire = def.action('formRootRetired', (run) => {
    run.set(mounted, false);
    run.set(epoch, run.get(epoch) + 1);
    run.set(implicitEligible, false);
    cancel(run);
  });
  const fieldsChanged = def.action('formFieldsChanged', (run) => {
    if (run.get(mounted)) refreshFields(run);
    const step = run.get(stage).step;
    if (step.kind === 'validate' || step.kind === 'waiting') cancel(run);
  });

  def.expose.action('__fieldChanged', fieldChanged, { legacyRequest: true });
  def.expose.action('getValues', getValues, { legacyRequest: true });
  def.expose.action('cancelSubmit', cancelSubmit, { legacyRequest: true });
  def.expose.action('requestSubmit', requestSubmit, { legacyRequest: true, disposed: false });
  def.expose.action('resetValidation', resetValidation, { legacyRequest: true });
  def.expose.action('requestReset', requestReset, { legacyRequest: true, disposed: false });

  const onKeyDown = def.action<[KeyFacts], void>('formKeyDown', (run, event) => {
    if (
      event.key !== 'Enter' ||
      event.repeat ||
      event.altKey ||
      event.ctrlKey ||
      event.metaKey ||
      event.shiftKey ||
      run.get(disabledState)
    )
      return;
    if (!run.get(implicitEligible)) return;
    beginSubmission(run, true);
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
  def.lifecycle.onUnmounted(retire);
  def.lifecycle.onBeforeDispose(retire);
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
