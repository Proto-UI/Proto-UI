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

  type FormView = { status: 'created' | 'mounted' | 'retired'; epoch: number };
  const view = def.state.define<FormView>('__authoring_formView', {
    initialize: () => ({ status: 'retired', epoch: 0 }),
  });
  const sequence = def.state.define<number>('__authoring_formSequence', { initialize: () => 0 });
  const stage = def.state.define<{
    generation: number;
    step: SubmissionStage;
  }>('__authoring_formStage', {
    initialize: () => ({ generation: 0, step: { kind: 'idle' } }),
  });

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
    for (let i = 0; typeof parts !== "undefined" && i < parts.length; i++) {
      const field = read(parts.at(i));
      if (typeof field !== "undefined" && !field.disabled && field.available && field.implicitSubmit) {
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

  const cancel = (run: ActionContext) => {
    const generation = run.get(stage).generation + 1;
    run.set(stage, { generation, step: { kind: 'idle' } });
    run.set(pendingState, false);
  };
  const beginSubmission = (run: ActionContext): boolean => {
    if (run.get(view).status !== "mounted" || run.get(disabledState)) return false;
    const generation = run.get(stage).generation + 1;
    run.set(pendingState, false);
    run.set(stage, { generation, step: { kind: 'begin' } });
    return true;
  };
  const finish = (
    run: ActionContext,
    generation: number,
    id: number,
    submission: StoredSubmission
  ): boolean => {
    const entries = entriesFrom(run);
    const validated = submissionFrom(entries.map((entry) => entry.snapshot));
    if (generation !== run.get(stage).generation) return false;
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
        run.set(stage, { generation, step: { kind: 'waiting', id, submission } });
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
    run.set(stage, { generation, step });
    return true;
  };
  const advance = (run: ActionContext, generation: number): boolean => {
    if (run.get(view).status !== "mounted") return false;
    const current = run.get(stage);
    if (current.generation !== generation) return false;
    const { step } = current;
    if (step.kind === 'begin') {
      const id = run.get(sequence) + 1;
      const submission = submissionFrom(entriesFrom(run).map((entry) => entry.snapshot));
      if (generation !== run.get(stage).generation) return false;
      run.set(sequence, id);
      run.set(submittedState, false);
      run.set(pendingState, true);
      run.set(stage, { generation, step: { kind: 'validate', id, submission } });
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
          if (generation !== run.get(stage).generation) return false;
        }
        return finish(run, generation, step.id, step.submission);
      } catch (error) {
        if (generation === run.get(stage).generation) cancel(run);
        throw error;
      }
    }
    if (step.kind === 'ready') {
      run.set(submittedState, true);
      run.set(stage, {
        generation,
        step: { kind: 'submit', id: step.id, values: step.values },
      });
      return true;
    }
    if (step.kind === 'invalid') {
      run.set(stage, { generation, step: { kind: 'focus', target: step.target } });
      run.emit(invalidEvent, { names: step.names });
      return true;
    }
    if (step.kind === 'submit' || step.kind === 'focus') {
      run.set(stage, { generation, step: { kind: 'idle' } });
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
      if (current.step.kind !== "idle" && current.step.kind !== "waiting") advance(run, current.generation);
    })
  );
  const fieldChanged = def.action("formFieldChanged", (run) => {
    if (run.get(view).status !== "mounted") return;
    refreshFields(run);
    const current = run.get(stage);
    if (current.step.kind === "waiting") {
      finish(run, current.generation, current.step.id, current.step.submission);
    }
  });
  const resetFields = (run: ActionContext, resetValues: boolean): boolean => {
    const owner = run.get(view);
    if (owner.status === "retired") return false;
    cancel(run);
    let complete = true;
    const parts = partsFrom(run);
    for (let i = 0; typeof parts !== 'undefined' && i < parts.length; i++) {
      const part = parts.at(i);
      if (resetValues) {
        const reset = part.getExpose<() => boolean>('__formReset');
        if (typeof reset !== 'function' || !reset()) complete = false;
      } else {
        const reset = part.getExpose<() => void>('resetValidation');
        if (typeof reset === 'function') reset();
      }
      if (run.get(view).epoch !== owner.epoch) return false;
    }
    run.set(submittedState, false);
    if (resetValues) run.emit(resetEvent, {});
    return complete;
  };
  const requestSubmit = def.action("requestSubmit", beginSubmission);
  const getValues = def.action("getValues", (run): FormValues => {
    const fields = run.get(view).status === "mounted" ? entriesFrom(run) : [];
    return submissionFrom(fields.map((entry) => entry.snapshot)).values;
  });
  const cancelSubmit = def.action("cancelSubmit", cancel);
  const resetValidation = def.action("resetValidation", (run) => {
    resetFields(run, false);
  });
  const requestReset = def.action("requestReset", (run) => resetFields(run, true));
  const sync = (run: ActionContext) => {
    const disabled = run.get(props.disabled);
    run.set(disabledState, disabled);
    run.set(labelState, run.get(props.ariaLabel));
    if (disabled) cancel(run);
  };
  const syncProps = def.action('syncFormProps', sync);
  const openView = (run: ActionContext, mounted: boolean) => {
    run.set<FormView>(view, { status: mounted ? "mounted" : "created", epoch: run.get(view).epoch + 1 });
    if (mounted) refreshFields(run);
    sync(run);
  };
  const created = def.action('formRootCreated', (run) => openView(run, false));
  const mountedAction = def.action('formRootMounted', (run) => openView(run, true));
  const retire = def.action('formRootRetired', (run) => {
    run.set<FormView>(view, { status: "retired", epoch: run.get(view).epoch + 1 });
    run.set(implicitEligible, false);
    cancel(run);
  });
  const fieldsChanged = def.action('formFieldsChanged', (run) => {
    if (run.get(view).status === "mounted") refreshFields(run);
    const step = run.get(stage).step;
    if (step.kind === 'validate' || step.kind === 'waiting') cancel(run);
  });

  def.expose.action('__fieldChanged', fieldChanged, { legacyRequest: true });
  def.expose.action('getValues', getValues, { legacyRequest: true });
  def.expose.action('cancelSubmit', cancelSubmit, { legacyRequest: true });
  def.expose.action('requestSubmit', requestSubmit, { legacyRequest: true });
  def.expose.action('resetValidation', resetValidation, { legacyRequest: true });
  def.expose.action('requestReset', requestReset, { legacyRequest: true });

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
    beginSubmission(run);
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
