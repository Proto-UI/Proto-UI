import {
  asAccessible,
  asControlLabel,
  asFocusable,
  asTrigger,
  delay,
  type ActionContext,
  type Definition,
  type TemplateNode,
  type FocusRequestOptions,
  type Presence,
  type PressCommitFacts,
  type ReadHandle,
  type Renderer,
  type StateHandle,
} from '@proto.ui/core/authoring';
import { asOptionalFieldControl } from './control-binding.proto';
import { FIELD_LABEL_PAIR } from './shared';
import { CHECKBOX_CONTEXT, CHECKBOX_FAMILY } from '../checkbox/shared';

type Binding = {
  state: {
    fieldDisabled: StateHandle<boolean>;
    fieldReadOnly: StateHandle<boolean>;
    fieldRequired: StateHandle<boolean>;
    invalid: StateHandle<boolean>;
    pending: StateHandle<boolean>;
  };
  authoringState?: Binding['state'];
  fieldContext: unknown;
  report: (
    next: {
      value: boolean;
      focused?: boolean;
      composing?: boolean;
      reason?: 'sync' | 'change' | 'blur';
    },
    run?: ActionContext
  ) => boolean;
  readPolicy?: (run: ActionContext) => {
    disabled: boolean;
    readOnly: boolean;
    required: boolean;
  };
};

export type CheckboxHookResult = {
  readonly checked: ReadHandle<boolean>;
  readonly indeterminate: ReadHandle<boolean>;
  readonly disabled: ReadHandle<boolean>;
  readonly readOnly: ReadHandle<boolean>;
  readonly required: ReadHandle<boolean>;
  readonly hovered: StateHandle<boolean>;
  readonly pressed: StateHandle<boolean>;
  readonly render: (renderer: Renderer) => TemplateNode | null;
};

export function setupCheckboxRoot(def: Definition): CheckboxHookResult {
  const binding = asOptionalFieldControl() as unknown as Binding;
  const bindingState = binding.authoringState ?? binding.state;
  const accessible = asAccessible();
  def.anatomy.claim(CHECKBOX_FAMILY, { role: 'root' });
  asTrigger();

  const props = def.props.define({
    checked: { type: 'boolean', optional: true },
    defaultChecked: { type: 'boolean', default: false, empty: 'fallback' },
    indeterminate: { type: 'boolean', optional: true },
    defaultIndeterminate: { type: 'boolean', default: false, empty: 'fallback' },
  });

  const checkedLocal = def.state.define<boolean>('__authoring_checkboxChecked', {
    initialize: (read) => {
      const c = read.get(props.checked) as Presence<boolean>;
      return c.kind === 'present' ? c.value : Boolean(read.get(props.defaultChecked));
    },
  });
  const indeterminateLocal = def.state.define<boolean>('__authoring_checkboxIndeterminate', {
    initialize: (read) => {
      const i = read.get(props.indeterminate) as Presence<boolean>;
      return i.kind === 'present' ? i.value : Boolean(read.get(props.defaultIndeterminate));
    },
  });
  let checkedOwnerEpoch = 0;
  let ownerTracking = false;
  let lastObservedChecked = false;
  const checked = def.derive<boolean>('checked', (read) => {
    const c = read.get(props.checked) as Presence<boolean>;
    const next = c.kind === 'present' ? Boolean(c.value) : Boolean(read.get(checkedLocal));
    if (ownerTracking && c.kind === 'present' && next !== lastObservedChecked) checkedOwnerEpoch++;
    lastObservedChecked = next;
    return next;
  });
  const indeterminate = def.derive<boolean>('indeterminate', (read) => {
    const i = read.get(props.indeterminate) as Presence<boolean>;
    return i.kind === 'present' ? i.value : read.get(indeterminateLocal);
  });
  // 外层 hook 只能捕获自己声明的状态，保留 Checkbox 消费者使用的三个公开名称。
  const disabled = def.derive('disabled', (read) => read.get(bindingState.fieldDisabled));
  const readOnly = def.derive('readOnly', (read) => read.get(bindingState.fieldReadOnly));
  const required = def.derive('required', (read) => read.get(bindingState.fieldRequired));
  const hovered = def.state.define<boolean>('hovered', { initialize: () => false });
  const pressed = def.state.define<boolean>('pressed', { initialize: () => false });
  const checkedA11y = def.derive<'true' | 'false' | 'mixed'>('checkedA11y', (read) =>
    read.get(indeterminate) ? 'mixed' : read.get(checked) ? 'true' : 'false'
  );
  type Phase =
    | 'idle'
    | 'activate'
    | 'clearMixed'
    | 'toggle'
    | 'emitChecked'
    | 'report'
    | 'resetChecked'
    | 'resetMixed'
    | 'resetReport'
    | 'resetEmit';
  const phase = def.state.define<Phase>('__authoring_checkboxPhase', {
    initialize: () => 'idle',
  });
  const reportSignal = def.state.define<number>('__authoring_checkboxReportSignal', {
    initialize: () => 0,
  });

  const focusable = asFocusable();
  focusable.configure({ disabled });

  accessible.role('checkbox');
  accessible.nameFromContent();
  accessible.state('checked', checkedA11y);

  const checkedChange = def.expose.event<{ checked: boolean; indeterminate: boolean }>(
    'checkedChange'
  );
  const indeterminateChange = def.expose.event<{ indeterminate: boolean }>('indeterminateChange');

  def.context.provide(CHECKBOX_CONTEXT, (read) => ({
    checked: read.get(checked),
    indeterminate: read.get(indeterminate),
    disabled: read.get(disabled),
  }));

  const active = def.state.define<boolean>('__authoring_checkboxActive', { initialize: () => false });
  const mounted = def.state.define<boolean>('__authoring_checkboxMounted', { initialize: () => false });
  const initialChecked = def.state.define<boolean>('__authoring_checkboxInitialChecked', {
    initialize: (read) => read.get(checkedLocal),
  });
  const initialIndeterminate = def.state.define<boolean>('__authoring_checkboxInitialMixed', {
    initialize: (read) => read.get(indeterminateLocal),
  });
  const lastDisabled = def.state.define<boolean>('__authoring_checkboxLastDisabled', { initialize: () => false });
  const lastReadOnly = def.state.define<boolean>('__authoring_checkboxLastReadOnly', { initialize: () => false });
  const ownerAtStart = def.state.define<number>('__authoring_checkboxOwner', { initialize: () => 0 });
  const before = def.state.define<boolean>('__authoring_checkboxBefore', { initialize: () => false });
  const mixed = def.state.define<boolean>('__authoring_checkboxMixed', { initialize: () => false });
  const readOnlyOf = (run: ActionContext) => run.get(readOnly);

  const reportField = (run: ActionContext, reason: 'sync' | 'change' | 'blur' = 'sync') => {
    if (run.get(active))
      binding.report(
        {
          value: Boolean(run.get(checked)),
          focused: Boolean(run.get(focusable.focused)),
          composing: false,
          reason,
        },
        run
      );
  };

  const available = (run: ActionContext) => {
    if (!run.get(active) || !run.get(mounted)) return false;
    const consumed = run.get(binding.fieldContext as never) as { kind: 'some' | 'none' };
    return consumed.kind === 'some';
  };

  const reportPending = def.state.define<boolean>('__authoring_checkboxReportPending', {
    initialize: () => false,
  });
  const reportBefore = def.state.define<boolean>('__authoring_checkboxReportBefore', {
    initialize: () => false,
  });
  const processReport = def.action('checkboxFieldReport', (run) => {
    if (!run.get(reportPending) || !available(run)) return;
    run.set(reportPending, false);
    reportField(run, run.get(checked) !== run.get(reportBefore) ? 'change' : 'sync');
  });
  def.observe(reportSignal, processReport);
  const reportTask = def.task<[], void>(
    'checkboxFieldReportTask',
    { policy: 'latest', lifetime: 'view' },
    async (task) => {
      const waited = await task.await(delay, 0);
      if (waited.kind === 'ok') task.set(reportSignal, task.get(reportSignal) + 1);
    }
  );
  const cancelReports = (run: ActionContext) => {
    run.cancel(reportTask);
    run.set(reportPending, false);
  };
  const scheduleReports = (run: ActionContext, initial: boolean) => {
    if (!available(run)) return;
    if (!run.get(reportPending)) run.set(reportBefore, initial);
    run.set(reportPending, true);
    run.start(reportTask);
  };

  const syncPolicyIn = (run: ActionContext) => {
    if (!run.get(active)) return;
    const nextDisabled = run.get(disabled);
    const nextReadOnly = run.get(readOnly);
    if (nextDisabled !== run.get(lastDisabled) || nextReadOnly !== run.get(lastReadOnly)) {
      run.set(phase, 'idle');
      cancelReports(run);
      run.set(lastDisabled, nextDisabled);
      run.set(lastReadOnly, nextReadOnly);
    }
    if (nextDisabled || nextReadOnly) run.set(pressed, false);
    if (nextDisabled) run.set(hovered, false);
    reportField(run, 'sync');
  };
  const syncPolicyAction = def.action('checkboxSyncPolicy', (run) => syncPolicyIn(run));

  const syncOwnerIn = (run: ActionContext) => {
    if (!run.get(active)) return;
    const c = run.get(props.checked) as Presence<boolean>;
    const i = run.get(props.indeterminate) as Presence<boolean>;
    if (c.kind === 'present') run.set(checkedLocal, c.value);
    if (i.kind === 'present') run.set(indeterminateLocal, i.value);
    reportField(run, 'sync');
  };
  const syncOwnerAction = def.action('checkboxSyncOwner', (run) => syncOwnerIn(run));

  // 每次提交只推进一个阶段。监听器中的新操作、策略变化和卸载可以替换后续阶段。
  const advance = def.action('advanceCheckbox', (run) => {
    const current = run.get(phase);
    if (current === 'idle') return;
    run.set(phase, 'idle');
    if (!run.get(active) || !run.get(mounted)) return;
    const controlledChecked = run.get(props.checked).kind === 'present';
    const controlledMixed = run.get(props.indeterminate).kind === 'present';
    if (current === 'report') {
      const initial = run.get(before);
      reportField(run, 'sync');
      scheduleReports(run, initial);
      return;
    }
    if (current === 'emitChecked') {
      run.emit(checkedChange, {
        checked: !run.get(before),
        indeterminate: run.get(mixed) ? false : run.get(indeterminate),
      });
      run.set(phase, 'report');
      return;
    }
    if (current === 'activate' || current === 'clearMixed' || current === 'toggle') {
      if (run.get(disabled) || readOnlyOf(run)) return;
      if (current === 'clearMixed') {
        run.emit(indeterminateChange, { indeterminate: false });
        run.set(phase, 'toggle');
        return;
      }
      if (current === 'activate') {
        run.set(before, run.get(checked));
        run.set(mixed, run.get(indeterminate));
        run.set(ownerAtStart, checkedOwnerEpoch);
        if (run.get(mixed)) {
          if (!controlledMixed) run.set(indeterminateLocal, false);
          run.set(phase, 'clearMixed');
          return;
        }
      } else if (run.get(ownerAtStart) !== checkedOwnerEpoch) {
        run.set(phase, 'report');
        return;
      }
      if (!controlledChecked) run.set(checkedLocal, !run.get(before));
      run.set(phase, 'emitChecked');
      return;
    }
    if (run.get(ownerAtStart) !== checkedOwnerEpoch) return;
    if (current === 'resetChecked') {
      if (!controlledChecked) run.set(checkedLocal, run.get(initialChecked));
      run.set(phase, 'resetMixed');
      return;
    }
    if (current === 'resetMixed') {
      if (!controlledMixed) run.set(indeterminateLocal, run.get(initialIndeterminate));
      run.set(phase, 'resetReport');
      return;
    }
    if (current === 'resetReport') {
      reportField(run, 'sync');
      if (run.get(ownerAtStart) !== checkedOwnerEpoch) return;
      if (controlledMixed) {
        run.emit(indeterminateChange, { indeterminate: run.get(initialIndeterminate) });
        run.set(phase, 'resetEmit');
        return;
      }
    }
    if (controlledChecked)
      run.emit(checkedChange, {
        checked: run.get(initialChecked),
        indeterminate: run.get(initialIndeterminate),
      });
  });
  def.observe(phase, advance);

  const startActivate = (run: ActionContext, key: string) => {
    if (!run.get(active) || !run.get(mounted)) return;
    run.set(pressed, false);
    run.set(phase, key === 'Enter' ? 'idle' : 'activate');
  };
  const activateAction = def.action<[], void>('checkboxActivate', (run) => startActivate(run, ''));
  const pressCommitAction = def.action<[PressCommitFacts], void>(
    'checkboxPressCommit',
    (run, facts) => startActivate(run, facts.key)
  );
  const resetAction = def.action<[], boolean>('resetValue', (run) => {
    if (!run.get(active) || !run.get(mounted)) return false;
    cancelReports(run);
    run.set(ownerAtStart, checkedOwnerEpoch);
    run.set(pressed, false);
    run.set(phase, 'resetChecked');
    return true;
  });
  const retireLocal = (run: ActionContext) => {
    cancelReports(run);
    run.set(phase, 'idle');
    run.set(mounted, false);
    run.set(active, false);
  };
  const initAction = def.action('checkboxInit', (run) => {
    run.set(active, true);
    lastObservedChecked = run.get(initialChecked);
    ownerTracking = true;
    syncPolicyIn(run);
  });
  const mountedAction = def.action('checkboxMounted', (run) => {
    run.set(active, true);
    run.set(mounted, true);
    syncOwnerIn(run);
    syncPolicyIn(run);
  });
  const unmountedAction = def.action('checkboxUnmounted', (run) => {
    retireLocal(run);
    run.set(hovered, false);
    run.set(pressed, false);
  });
  const disposeAction = def.action('checkboxDispose', retireLocal);

  const focusSelfAction = def.action<[FocusRequestOptions?], void>('focusSelf', (run, options) => {
    if (run.get(disabled)) return;
    run.focusSelf(options);
  });

  const focusReportAction = def.action('checkboxFocusReport', (run) => {
    if (!run.get(active)) return;
    reportField(run, Boolean(run.get(focusable.focused)) ? 'sync' : 'blur');
  });

  def.observe(
    [bindingState.fieldDisabled, bindingState.fieldReadOnly, bindingState.fieldRequired],
    syncPolicyAction
  );
  def.observe(focusable.focused, focusReportAction);
  def.observe([props.checked, props.indeterminate], syncOwnerAction);

  def.lifecycle.onCreated(initAction);
  def.lifecycle.onMounted(mountedAction);
  def.lifecycle.onUnmounted(unmountedAction);
  def.lifecycle.onBeforeDispose(disposeAction);

  def.event.on('press.commit', pressCommitAction);
  asControlLabel().target(activateAction, FIELD_LABEL_PAIR);
  def.event.onGlobal(
    'key.down',
    def.action('checkboxKeyDown', () => {}),
    {
      preventDefault: (read, event) =>
        !read.get(bindingState.fieldDisabled) && read.get(focusable.focused) && event.key === ' ',
    }
  );
  def.event.on(
    'pointer.enter',
    def.action('checkboxPointerEnter', (run) => {
      if (!run.get(disabled)) run.set(hovered, true);
    })
  );
  const leaveAction = def.action('checkboxPointerLeave', (run) => {
    run.set(hovered, false);
    if (run.get(active)) run.set(pressed, false);
  });
  def.event.on('pointer.leave', leaveAction);
  def.event.on('pointer.cancel', leaveAction);
  def.event.on('press.cancel', leaveAction);
  def.event.on(
    'pointer.down',
    def.action('checkboxPointerDown', (run) => {
      if (!run.get(disabled) && !readOnlyOf(run)) run.set(pressed, true);
    })
  );
  def.event.on(
    'pointer.up',
    def.action('checkboxPointerUp', (run) => run.set(pressed, false))
  );

  def.expose.state('checked', checked);
  def.expose.state('disabled', disabled);
  def.expose.state('readOnly', readOnly);
  def.expose.state('required', required);
  def.expose.state('hovered', hovered);
  def.expose.state('pressed', pressed);
  def.expose.state('indeterminate', indeterminate);
  def.expose.state('focused', focusable.focused);
  def.expose.state('focusVisible', focusable.focusVisible);
  def.expose.action('focusSelf', focusSelfAction);
  def.expose.action('resetValue', resetAction);
  accessible.action('activate', activateAction);

  return {
    checked,
    indeterminate,
    disabled,
    readOnly,
    required,
    hovered,
    pressed,
    render: (renderer) => renderer.el('div', {}, [renderer.slot()]),
  };
}
