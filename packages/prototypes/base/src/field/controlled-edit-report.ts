import {
  delay,
  type ActionContext,
  type ActionHandle,
  type Definition,
  type FocusRequestOptions,
  type Option,
  type Presence,
  type PropHandle,
  type ReadHandle,
  type StateHandle,
  type TextEditFacts,
} from '@proto.ui/core/authoring';
import type {
  FieldControlChangeDetail,
  FieldControlCompositionDetail,
  FieldControlReport,
  FieldControlValueChangeDetail,
} from './types';

type EditReason = 'input' | 'change' | 'compositionend';
type Phase =
  | 'idle'
  | 'mount'
  | 'inputComposition'
  | 'emitInput'
  | 'emitChange'
  | 'startComposition'
  | 'emitStart'
  | 'endComposition'
  | 'emitEnd'
  | 'settleValue'
  | 'resetValue'
  | 'resetComposition'
  | 'resetReport'
  | 'notify';

type TextEditor = {
  value: StateHandle<string>;
  initialValue: StateHandle<string>;
  creationControlled: StateHandle<boolean>;
  valueProp: PropHandle<Presence<string>>;
  composing: StateHandle<boolean>;
  focused: ReadHandle<boolean>;
  disabled: StateHandle<boolean>;
  readOnly: StateHandle<boolean>;
  multiline: boolean;
  readPolicy(run: ActionContext): { disabled: boolean };
  binding?: { report(next: FieldControlReport, run: ActionContext): boolean };
};

type TextEdits = {
  onEdit: ActionHandle<[TextEditFacts], void>;
  focusSelf: ActionHandle<[FocusRequestOptions?], void>;
  cancelReport(run: ActionContext): void;
  report(run: ActionContext, reason: 'sync' | 'blur'): void;
};

function optionText(value: Option<string>): string | null {
  return value.kind === 'some' ? value.value : null;
}

/** 每个阶段只提交一次。重入编辑替换尚未送达的候选值，卸载清除整个编辑过程。 */
export function defineTextEdits(def: Definition, editor: TextEditor): TextEdits {
  const valueChange = def.expose.event<FieldControlValueChangeDetail>('valueChange');
  const change = def.expose.event<FieldControlChangeDetail>('change');
  const compositionStart = def.expose.event<FieldControlCompositionDetail>('compositionStart');
  const compositionUpdate = def.expose.event<FieldControlCompositionDetail>('compositionUpdate');
  const compositionEnd = def.expose.event<FieldControlCompositionDetail>('compositionEnd');
  const phase = def.state.define<Phase>('__authoring_textEditPhase', { initialize: () => 'idle' });
  const pending = def.state.define<Option<TextEditFacts>>('__authoring_textEdit', {
    initialize: () => ({ kind: 'none' }),
  });
  const mounted = def.state.define<boolean>('__authoring_textMounted', { initialize: () => false });
  type FocusRequest = { id: number; options?: FocusRequestOptions };
  const focusRequest = def.state.define<FocusRequest>('__authoring_textFocus', {
    initialize: () => ({ id: 0 }),
  });
  const completed = def.state.define<number>('__authoring_textFocusCompleted', {
    initialize: () => 0,
  });
  const expireFocus = def.task<[number], void>(
    'expireTextFocus',
    { policy: 'latest', lifetime: 'view' },
    async (task, id) => {
      const waited = await task.await(delay, 0);
      if (waited.kind === 'ok' && task.get(focusRequest).id === id) task.set(completed, id);
    }
  );
  // 订阅者可在禁用通知中同步更新策略。观察者执行后，新的禁用请求直接失效。
  const settledDisabled = def.state.define<boolean>('__authoring_textDisabledSettled', {
    initialize: () => false,
  });
  def.observe(
    editor.disabled,
    def.action('settleTextDisabled', (run) => run.set(settledDisabled, run.get(editor.disabled)))
  );
  const focusSelf = def.action<[FocusRequestOptions?], void>('focusSelf', (run, options) => {
    if (!run.get(mounted) || (run.get(editor.disabled) && run.get(settledDisabled))) return;
    const id = run.get(focusRequest).id + 1;
    run.set<FocusRequest>(focusRequest, typeof options === 'undefined' ? { id } : { id, options });
  });
  def.observe(
    [focusRequest, editor.disabled],
    def.action('applyTextFocus', (run) => {
      const request = run.get(focusRequest);
      if (run.get(completed) === request.id || !run.get(mounted)) return;
      if (run.get(editor.disabled) || editor.readPolicy(run).disabled) {
        run.start(expireFocus, request.id);
        return;
      }
      run.cancel(expireFocus);
      run.set(completed, request.id);
      run.focusSelf(request.options);
    })
  );
  const ready = def.state.define<number>('__authoring_textReportReady', { initialize: () => 0 });
  const deferred = def.state.define<EditReason | ''>('__authoring_textReportReason', {
    initialize: () => '',
  });
  const report = (run: ActionContext, reason: EditReason | 'sync' | 'blur') => {
    if (typeof editor.binding === 'undefined') return;
    editor.binding.report(
      {
        value: run.get(editor.value),
        focused: run.get(editor.focused),
        composing: run.get(editor.composing),
        reason,
      },
      run
    );
  };

  // 受控编辑等待外层提交。任务只保存通知原因，实际值在通知时重新读取。
  const notify = def.task<[], void>(
    'textEditReport',
    { policy: 'latest', lifetime: 'view' },
    async (task) => {
      const waited = await task.await(delay, 0);
      if (waited.kind === 'ok') task.set(ready, task.get(ready) + 1);
    }
  );
  const cancelReport = (run: ActionContext) => {
    run.cancel(notify);
    run.set(deferred, '');
  };
  def.observe(
    ready,
    def.action('reportTextEdit', (run) => {
      const reason = run.get(deferred);
      if (reason === '' || !run.get(mounted)) return;
      run.set(deferred, '');
      report(run, reason);
    })
  );

  const updateValue = (run: ActionContext, candidate: string) => {
    if (
      !run.get(editor.creationControlled) &&
      !run.get(editor.readOnly) &&
      !run.get(editor.disabled)
    )
      run.set(editor.value, candidate);
  };
  const emitReset = (run: ActionContext) => {
    run.emit(valueChange, {
      value: run.get(editor.initialValue),
      composing: false,
      data: null,
      inputType: null,
    });
  };
  const advance = def.action('advanceTextEdit', (run) => {
    const current = run.get(phase);
    if (current === 'idle' || !run.get(mounted)) return;
    run.set(phase, 'idle');
    if (current === 'mount') {
      report(run, 'sync');
      return;
    }
    const edit = run.get(pending);
    if (edit.kind === 'none') return;
    const facts = edit.value;
    if (current === 'inputComposition') {
      run.set(editor.composing, facts.composing);
      run.set(phase, 'emitInput');
    } else if (current === 'emitInput' || current === 'emitChange') {
      if (current === 'emitInput') {
        run.emit(valueChange, {
          value: facts.value,
          composing: facts.composing,
          data: optionText(facts.data),
          inputType: optionText(facts.inputType),
        });
      } else run.emit(change, { value: facts.value });
      run.set(phase, editor.multiline ? 'notify' : 'settleValue');
    } else if (current === 'settleValue') {
      if (!run.get(editor.creationControlled)) run.set(editor.value, facts.value);
      run.set(phase, 'notify');
    } else if (current === 'startComposition') {
      run.set(phase, 'emitStart');
      report(run, 'sync');
    } else if (current === 'emitStart') {
      run.set(pending, { kind: 'none' });
      run.emit(compositionStart, { value: facts.value, data: optionText(facts.data) });
    } else if (current === 'endComposition') {
      updateValue(run, facts.value);
      run.set(phase, 'emitEnd');
    } else if (current === 'emitEnd') {
      run.emit(compositionEnd, { value: facts.value, data: optionText(facts.data) });
      run.set(phase, 'notify');
    } else if (current === 'resetValue') {
      if (editor.multiline || !run.get(editor.creationControlled))
        run.set(editor.value, facts.value);
      run.set(phase, 'resetComposition');
    } else if (current === 'resetComposition') {
      if (!editor.multiline) run.set(editor.composing, false);
      else if (run.get(editor.creationControlled)) emitReset(run);
      run.set(phase, 'resetReport');
    } else if (current === 'resetReport') {
      run.set(pending, { kind: 'none' });
      report(run, 'sync');
    } else {
      run.set(pending, { kind: 'none' });
      if (typeof editor.binding === 'undefined') return;
      const reason =
        facts.type === 'input' ? 'input' : facts.type === 'change' ? 'change' : 'compositionend';
      const controlled = editor.multiline
        ? run.get(editor.creationControlled)
        : run.get(editor.valueProp).kind === 'present';
      if (controlled) {
        run.set(deferred, reason);
        run.start(notify);
        report(run, 'sync');
      } else report(run, reason);
    }
  });
  def.observe(phase, advance);

  const onEdit = def.action<[TextEditFacts], void>('onEdit', (run, facts) => {
    if (facts.type === 'selectionChange' || !run.get(mounted)) return;
    if (facts.type === 'compositionUpdate') {
      run.set(phase, 'idle');
      run.set(pending, { kind: 'none' });
      run.emit(compositionUpdate, { value: facts.value, data: optionText(facts.data) });
      return;
    }
    run.set(pending, { kind: 'some', value: facts });
    if (facts.type === 'reset') {
      cancelReport(run);
      if (editor.multiline) run.set(editor.composing, false);
      else if (run.get(editor.creationControlled) && run.get(editor.valueProp).kind === 'present')
        emitReset(run);
      run.set(phase, 'resetValue');
    } else if (facts.type === 'compositionStart') {
      cancelReport(run);
      run.set(editor.composing, true);
      run.set(phase, 'startComposition');
    } else if (facts.type === 'compositionEnd') {
      run.set(editor.composing, false);
      run.set(phase, 'endComposition');
    } else {
      updateValue(run, facts.value);
      run.set(phase, facts.type === 'input' ? 'inputComposition' : 'emitChange');
    }
  });
  def.lifecycle.onMounted(
    def.action('mountTextEditor', (run) => {
      run.set(mounted, true);
      if (editor.multiline) {
        run.set(editor.composing, false);
        run.set(phase, 'mount');
      }
    })
  );
  const retire = def.action('retireTextEditor', (run) => {
    cancelReport(run);
    run.cancel(expireFocus);
    run.set(completed, run.get(focusRequest).id);
    run.set(mounted, false);
    run.set(phase, 'idle');
    run.set(pending, { kind: 'none' });
    run.set(editor.composing, false);
  });
  def.lifecycle.onUnmounted(retire);
  def.lifecycle.onBeforeDispose(retire);
  return { onEdit, focusSelf, cancelReport, report };
}
