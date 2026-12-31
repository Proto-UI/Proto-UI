import {
  asAccessible,
  asControlLabel,
  asFocusable,
  asTrigger,
  delay,
  defineAsHook,
  definePrototype,
  list,
  type ActionContext,
  type AsHook,
  type AxisSample,
  type Definition,
  type TemplateNode,
  type FocusRequestOptions,
  type ReadHandle,
  type Renderer,
  type StateHandle,
} from '@proto.ui/core/authoring';
import type { ExposeMethod, ExposeState } from '@proto.ui/core';
import { SWITCH_CONTEXT, SWITCH_FAMILY, type SwitchContextValue } from '../switch/shared';
import type { SwitchRootAsHookContract, SwitchRootExposes, SwitchRootProps } from '../switch/types';
import { asOptionalFieldControl } from './control-binding.proto';
import { FIELD_LABEL_PAIR } from './shared';
import type { FieldControlBindingHandles, FieldControlBindingProps } from './types';

export type FieldSwitchProps = SwitchRootProps & FieldControlBindingProps;
export type FieldSwitchExposes = SwitchRootExposes & {
  invalid: ExposeState<boolean>;
  pending: ExposeState<boolean>;
  resetValue: ExposeMethod<() => boolean>;
};
export type FieldSwitchAsHookContract = SwitchRootAsHookContract & {
  asHooks: { 'as-optional-field-control': FieldControlBindingHandles };
};

type SwitchHookResult = {
  readonly checked: ReadHandle<boolean>;
  readonly disabled: ReadHandle<boolean>;
  readonly hovered: StateHandle<boolean>;
  readonly pressed: StateHandle<boolean>;
  readonly percentage: StateHandle<number>;
  readonly dragging: StateHandle<boolean>;
  readonly draggable: StateHandle<boolean>;
  readonly direction: StateHandle<'ltr' | 'rtl'>;
  readonly render: (renderer: Renderer) => TemplateNode | null;
};

function setupFieldSwitch(def: Definition): SwitchHookResult {
  const binding = asOptionalFieldControl();
  const bindingState = binding.authoringState;
  const accessible = asAccessible();
  def.anatomy.claim(SWITCH_FAMILY, { role: 'root' });
  asTrigger();

  const props = def.props.define({
    checked: { type: 'boolean', optional: true },
    defaultChecked: { type: 'boolean', default: false, empty: 'fallback' },
    draggable: { type: 'boolean', default: true, empty: 'fallback' },
    direction: { type: 'enum', options: ['ltr', 'rtl'], default: 'ltr', empty: 'fallback' },
  });

  const checkedLocal = def.state.define<boolean>('__authoring_switchChecked', {
    initialize: (read) => {
      const c = read.get(props.checked);
      return c.kind === 'present' ? c.value : read.get(props.defaultChecked);
    },
  });
  let ownerTracking = false;
  let lastControlledChecked = false;
  let lastObservedChecked = false;
  let ownerPropTransitions = 0;
  let handledPropTransitions = 0;
  let interactionEpoch = 0;
  let intentEpoch = 0;
  const checked = def.derive<boolean>('checked', (read) => {
    const c = read.get(props.checked);
    const controlledNow = c.kind === 'present';
    const next = controlledNow ? Boolean(c.value) : Boolean(read.get(checkedLocal));
    if (
      ownerTracking &&
      (controlledNow !== lastControlledChecked || (controlledNow && next !== lastObservedChecked))
    ) {
      ownerPropTransitions++;
      intentEpoch++;
      interactionEpoch++;
    }
    lastControlledChecked = controlledNow;
    lastObservedChecked = next;
    return next;
  });
  const disabled = def.derive<boolean>('disabled', (read) =>
    Boolean(read.get(bindingState.fieldDisabled))
  );
  const hovered = def.state.define<boolean>('hovered', { initialize: () => false });
  const pressed = def.state.define<boolean>('pressed', { initialize: () => false });
  const percentage = def.state.define<number>('percentage', {
    initialize: (read) => (read.get(checked) ? 100 : 0),
    constraints: { min: 0, max: 100 },
  });
  const dragging = def.state.define<boolean>('dragging', { initialize: () => false });
  const draggable = def.state.define<boolean>('draggable', {
    initialize: (read) => read.get(props.draggable),
  });
  const direction = def.state.define<'ltr' | 'rtl'>('direction', {
    initialize: (read) => read.get(props.direction),
  });
  const axisEpoch = def.state.define<number>('__authoring_switchAxisEpoch', {
    initialize: () => 0,
  });
  const readyReports = def.state.define<string[]>('__authoring_switchReports', {
    initialize: () => [],
  });

  const focusable = asFocusable();
  focusable.configure({ disabled });

  let active = false;
  let live = true;
  let viewEpoch = 0;
  let accepted = false;
  let startProgress = 0;
  let controlled = false;
  let initialChecked = false;
  let knownChecked = false;
  let lastDisabled = false;
  const readOnlyOf = (run: ActionContext) => Boolean(run.get(bindingState.fieldReadOnly));

  const reportField = (run: ActionContext, reason: 'sync' | 'change' | 'blur' = 'sync') => {
    if (!live || !active) return;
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

  const reportTask = def.task<[string], void>(
    'switchFieldReportTask',
    { policy: 'parallel', lifetime: 'view' },
    async (task, baseline) => {
      const waited = await task.await(delay, 0);
      if (waited.kind !== 'ok') return;
      task.set(readyReports, list.append(task.get(readyReports), baseline));
    }
  );
  const cancelReportTasks = (run: ActionContext) => {
    run.cancel(reportTask);
    run.set(readyReports, []);
  };
  const processReport = def.action('switchFieldReport', (run) => {
    const reports = run.get(readyReports);
    if (list.length(reports) === 0) return;
    const view = viewEpoch;
    run.set(readyReports, []);
    for (let i = 0; i < list.length(reports); i++) {
      if (!live || !active || viewEpoch !== view || run.get(disabled) || readOnlyOf(run)) return;
      const baseline = reports[i]!;
      if (baseline === 'always' || run.get(checked) !== (baseline === 'checked'))
        reportField(run, 'change');
    }
  });
  def.observe(readyReports, processReport);
  const notifyFieldChange = (run: ActionContext, requireChangeFrom?: boolean) => {
    if (!live || !active) return;
    const baseline =
      typeof requireChangeFrom === 'undefined'
        ? 'always'
        : requireChangeFrom
          ? 'checked'
          : 'unchecked';
    run.start(reportTask, baseline);
  };

  const settleProgress = (run: ActionContext) => {
    if (!run.get(dragging)) run.set(percentage, run.get(checked) ? 100 : 0);
  };
  const syncAxisIn = (run: ActionContext) => {
    run.set(draggable, run.get(props.draggable));
    run.set(direction, run.get(props.direction));
  };
  const invalidatePreviewIn = (run: ActionContext, rearm = true) => {
    interactionEpoch++;
    accepted = false;
    run.set(axisEpoch, (run.get(axisEpoch) as number) + 1);
    run.set(dragging, false);
    run.set(pressed, false);
    settleProgress(run);
    if (rearm) syncAxisIn(run);
  };

  const syncDisabledIn = (run: ActionContext, nextDisabled: boolean) => {
    if (nextDisabled !== lastDisabled) {
      lastDisabled = nextDisabled;
      intentEpoch++;
    }
    if (nextDisabled) {
      cancelReportTasks(run);
      invalidatePreviewIn(run, false);
      run.set(hovered, false);
      run.set(pressed, false);
    }
    syncAxisIn(run);
    settleProgress(run);
  };
  const syncDisabledAction = def.action('switchSyncDisabled', (run) => {
    if (!active) return;
    syncDisabledIn(run, Boolean(run.get(bindingState.fieldDisabled)));
  });

  const readOnlyWatchAction = def.action('switchReadOnlyWatch', (run) => {
    intentEpoch++;
    const ro = readOnlyOf(run);
    if (ro) cancelReportTasks(run);
    if (active) invalidatePreviewIn(run, true);
  });

  const syncPropsIn = (run: ActionContext) => {
    if (!active) return;
    const transitioned = ownerPropTransitions !== handledPropTransitions;
    handledPropTransitions = ownerPropTransitions;
    const c = run.get(props.checked);
    const nextControlled = c.kind === 'present';
    const prevControlled = controlled;
    let changed = nextControlled !== prevControlled || transitioned;
    controlled = nextControlled;
    if (nextControlled) {
      const observed = Boolean(c.value);
      if (observed !== knownChecked) changed = true;
      knownChecked = observed;
      run.set(checkedLocal, observed);
    } else {
      knownChecked = Boolean(run.get(checkedLocal));
    }
    if (changed) intentEpoch++;
    if (changed) invalidatePreviewIn(run, true);
    else settleProgress(run);
    reportField(run, 'sync');
  };
  const syncPropsAction = def.action('switchSyncProps', (run) => syncPropsIn(run));

  const syncInteractionPropsAction = def.action('switchSyncInteractionProps', (run) => {
    if (!active) return;
    intentEpoch++;
    invalidatePreviewIn(run, true);
    settleProgress(run);
  });

  type Phase =
    | 'idle'
    | 'activate'
    | 'toggle'
    | 'settle'
    | 'emit'
    | 'report'
    | 'dragPress'
    | 'dragPreview'
    | 'dragEnd'
    | 'reset'
    | 'resetProgress'
    | 'resetReport'
    | 'ownerProgress'
    | 'ownerReport';
  const phase = def.state.define<Phase>('__authoring_switchPhase', { initialize: () => 'idle' });
  const intent = def.state.define<number>('__authoring_switchIntent', { initialize: () => 0 });
  const operation = def.state.define<number>('__authoring_switchOperation', {
    initialize: () => 0,
  });
  const proposed = def.state.define<boolean>('__authoring_switchProposed', {
    initialize: () => false,
  });
  const firstDelta = def.state.define<number>('__authoring_switchFirstDelta', {
    initialize: () => 0,
  });
  const checkedChange = def.expose.event<{ checked: boolean }>('checkedChange');

  const requestCheckedIn = (run: ActionContext, next: boolean) => {
    if (run.get(disabled) || readOnlyOf(run) || next === run.get(checked)) return;
    run.set(intent, ++intentEpoch);
    run.set(operation, ++interactionEpoch);
    run.set(proposed, next);
    if (!controlled) {
      run.set(checkedLocal, next);
      knownChecked = next;
    }
    run.set(phase, 'settle');
  };
  const activateAction = def.action<[], void>('switchActivate', (run) => {
    if (!live || !active) return;
    run.set(intent, ++intentEpoch);
    run.set(pressed, false);
    run.set(phase, 'activate');
  });

  const applyDelta = (run: ActionContext, delta: number, end: boolean) => {
    const position = startProgress + delta;
    const progress = position < 0 ? 0 : position > 1 ? 1 : position;
    if (end) {
      accepted = false;
      run.set(dragging, false);
      run.set(pressed, false);
      settleProgress(run);
      run.set(proposed, progress >= 0.5);
      run.set(operation, interactionEpoch);
      run.set(phase, 'dragEnd');
    } else if (run.get(dragging)) run.set(percentage, progress * 100);
    else settleProgress(run);
  };
  const onAxisAction = def.action<[AxisSample], void>('switchAxis', (run, sample) => {
    if (!live || !active) return;
    if (sample.phase === 'cancel') {
      interactionEpoch++;
      accepted = false;
      run.set(hovered, false);
      run.set(dragging, false);
      run.set(pressed, false);
      settleProgress(run);
      return;
    }
    if (sample.phase === 'start') {
      if (run.get(disabled) || readOnlyOf(run) || !run.get(draggable)) return;
      intentEpoch++;
      run.set(operation, ++interactionEpoch);
      accepted = true;
      startProgress = run.get(checked) ? 1 : 0;
    }
    if (!accepted) return;
    if (!(sample.totalX > -Infinity && sample.totalX < Infinity)) {
      invalidatePreviewIn(run, true);
      return;
    }
    if (sample.phase === 'start') {
      run.set(firstDelta, sample.totalX);
      run.set(dragging, true);
      run.set(phase, 'dragPress');
    } else applyDelta(run, sample.totalX, sample.phase === 'end');
  });

  const resetAction = def.action<[], boolean>('resetValue', (run) => {
    if (!active || !live) return false;
    run.set(intent, ++intentEpoch);
    cancelReportTasks(run);
    invalidatePreviewIn(run, false);
    run.set(phase, 'reset');
    return true;
  });

  // 交互提交后再推进下一步。owner 的同步回写可以终止提案，但仍需报告最终值。
  const advance = def.action('advanceSwitch', (run) => {
    const current = run.get(phase);
    if (current === 'idle') return;
    run.set(phase, 'idle');
    if (!live || !active) return;
    const sameIntent = run.get(intent) === intentEpoch;
    const sameOperation = run.get(operation) === interactionEpoch;
    if (current === 'dragPress' || current === 'dragPreview') {
      if (!accepted || !sameOperation || run.get(disabled)) return;
      if (current === 'dragPress') {
        run.set(pressed, true);
        run.set(phase, 'dragPreview');
      } else applyDelta(run, run.get(firstDelta), false);
      return;
    }
    if (current === 'dragEnd') {
      if (sameOperation) requestCheckedIn(run, run.get(proposed));
      return;
    }
    if (current === 'report') {
      if (sameIntent && sameOperation && !run.get(disabled) && !readOnlyOf(run))
        settleProgress(run);
      const before = !run.get(proposed);
      const view = viewEpoch;
      if (run.get(checked) !== before) {
        reportField(run, 'sync');
        if (live && active && viewEpoch === view) notifyFieldChange(run);
      } else if (controlled) notifyFieldChange(run, before);
      return;
    }
    if (!sameIntent) return;
    if (current === 'activate') {
      settleProgress(run);
      run.set(phase, 'toggle');
    } else if (current === 'toggle') {
      if (run.get(disabled) || readOnlyOf(run)) return;
      if (accepted) invalidatePreviewIn(run, true);
      requestCheckedIn(run, !run.get(checked));
    } else if (current === 'reset') {
      run.set(operation, interactionEpoch);
      if (!controlled) {
        run.set(checkedLocal, initialChecked);
        knownChecked = initialChecked;
      }
      run.set(phase, 'resetProgress');
    } else if (sameOperation) {
      if (current === 'settle' || current === 'emit') {
        if (run.get(disabled) || readOnlyOf(run)) return;
        if (current === 'settle') {
          settleProgress(run);
          run.set(phase, 'emit');
        } else {
          run.emit(checkedChange, { checked: run.get(proposed) });
          run.set(phase, 'report');
        }
      } else if (current === 'resetProgress' || current === 'ownerProgress') {
        settleProgress(run);
        run.set(phase, current === 'resetProgress' ? 'resetReport' : 'ownerReport');
      } else {
        const owner = intentEpoch;
        const epoch = interactionEpoch;
        reportField(run, 'sync');
        if (
          current === 'resetReport' &&
          controlled &&
          live &&
          active &&
          owner === intentEpoch &&
          epoch === interactionEpoch
        ) {
          run.emit(checkedChange, { checked: initialChecked });
          run.set(phase, 'ownerProgress');
        }
      }
    }
  });
  def.observe(phase, advance);

  const initAction = def.action('switchInit', (run) => {
    active = true;
    live = true;
    const c = run.get(props.checked);
    controlled = c.kind === 'present';
    initialChecked = c.kind === 'present' ? c.value : run.get(props.defaultChecked);
    knownChecked = initialChecked;
    lastDisabled = false;
    lastControlledChecked = controlled;
    lastObservedChecked = initialChecked;
    ownerPropTransitions = 0;
    handledPropTransitions = 0;
    ownerTracking = true;
    run.set(checkedLocal, initialChecked);
    syncDisabledIn(run, Boolean(run.get(bindingState.fieldDisabled)));
    settleProgress(run);
    reportField(run, 'sync');
  });
  const mountedAction = def.action('switchMounted', (run) => {
    active = true;
    live = true;
    run.set(axisEpoch, (run.get(axisEpoch) as number) + 1);
    syncPropsIn(run);
    syncDisabledIn(run, Boolean(run.get(bindingState.fieldDisabled)));
    syncAxisIn(run);
    settleProgress(run);
    reportField(run, 'sync');
  });
  const unmountedAction = def.action('switchUnmounted', (run) => {
    active = false;
    live = false;
    viewEpoch++;
    cancelReportTasks(run);
    run.set(phase, 'idle');
    run.set(hovered, false);
    invalidatePreviewIn(run, false);
  });
  const disposeAction = def.action('switchDispose', (run) => {
    active = false;
    live = false;
    viewEpoch++;
    cancelReportTasks(run);
    run.set(phase, 'idle');
    accepted = false;
    interactionEpoch++;
  });

  const focusSelfAction = def.action<[FocusRequestOptions?], void>('focusSelf', (run, options) => {
    if (run.get(disabled)) return;
    if (typeof options !== 'undefined') run.focusSelf(options);
    else run.focusSelf();
  });
  const focusReportAction = def.action('switchFocusReport', (run) => {
    if (!active) return;
    reportField(run, Boolean(run.get(focusable.focused)) ? 'sync' : 'blur');
  });

  def.context.provide(
    SWITCH_CONTEXT,
    (read): SwitchContextValue => ({
      checked: read.get(checked),
      disabled: read.get(disabled),
      percentage: read.get(percentage),
      pressed: read.get(pressed),
      dragging: read.get(dragging),
      draggable: read.get(draggable),
      direction: read.get(direction) === 'rtl' ? 'rtl' : 'ltr',
    })
  );

  const axisDisabled = def.derive<boolean>(
    'axisDisabled',
    (read) => !live || Boolean(read.get(disabled)) || !read.get(draggable)
  );
  const axisReadOnly = def.derive<boolean>('axisReadOnly', (read) =>
    Boolean(read.get(bindingState.fieldReadOnly))
  );
  def.view.axis({
    mode: 'horizontal',
    direction,
    activation: 'directional',
    contactBasis: 'cancel-on-extent-change',
    family: SWITCH_FAMILY,
    inputRole: 'root',
    geometryRole: 'root',
    travelRole: 'thumb',
    disabled: axisDisabled,
    readOnly: axisReadOnly,
    reverse: false,
    epoch: axisEpoch,
    onSample: onAxisAction,
  });

  accessible.role('switch');
  accessible.nameFromContent();
  accessible.state('checked', checked);
  accessible.action('activate', activateAction);
  asControlLabel().target(activateAction, FIELD_LABEL_PAIR);

  def.event.onGlobal(
    'key.down',
    def.action('switchKeyDown', () => {}),
    {
      preventDefault: (read, event) =>
        !read.get(bindingState.fieldDisabled) && read.get(focusable.focused) && event.key === ' ',
    }
  );
  def.event.on('press.commit', activateAction);
  def.event.on(
    'pointer.enter',
    def.action('switchPointerEnter', (run) => {
      if (!run.get(disabled)) run.set(hovered, true);
    })
  );
  def.event.on(
    'pointer.leave',
    def.action('switchPointerLeave', (run) => {
      run.set(hovered, false);
      if (run.get(dragging)) return;
      run.set(pressed, false);
      settleProgress(run);
    })
  );
  const cancelTransientPointer = def.action('switchCancelTransientPointer', (run) => {
    if (accepted) return;
    run.set(hovered, false);
    run.set(pressed, false);
    settleProgress(run);
  });
  def.event.on('pointer.cancel', cancelTransientPointer);
  def.event.on('press.cancel', cancelTransientPointer);
  def.event.on(
    'pointer.down',
    def.action('switchPointerDown', (run) => {
      if (run.get(disabled) || readOnlyOf(run)) return;
      intentEpoch++;
      run.set(pressed, true);
      settleProgress(run);
    })
  );
  def.event.on(
    'pointer.up',
    def.action('switchPointerUp', (run) => {
      if (accepted) return;
      run.set(pressed, false);
      settleProgress(run);
    })
  );

  def.lifecycle.onCreated(initAction);
  def.lifecycle.onMounted(mountedAction);
  def.lifecycle.onUnmounted(unmountedAction);
  def.lifecycle.onBeforeDispose(disposeAction);

  def.observe([props.checked], syncPropsAction);
  def.observe(bindingState.fieldDisabled, syncDisabledAction);
  def.observe(bindingState.fieldReadOnly, readOnlyWatchAction);
  def.observe([props.draggable, props.direction], syncInteractionPropsAction);
  def.observe(focusable.focused, focusReportAction);

  def.expose.state('checked', checked);
  def.expose.state('disabled', disabled);
  def.expose.state('hovered', hovered);
  def.expose.state('focused', focusable.focused);
  def.expose.state('focusVisible', focusable.focusVisible);
  def.expose.state('pressed', pressed);
  def.expose.state('percentage', percentage);
  def.expose.state('dragging', dragging);
  def.expose.action('focusSelf', focusSelfAction);
  def.expose.action('resetValue', resetAction);

  return {
    checked,
    disabled,
    hovered,
    pressed,
    percentage,
    dragging,
    draggable,
    direction,
    render: (renderer) => renderer.el('div', {}, [renderer.slot()]),
  };
}

export const asFieldSwitch: AsHook<SwitchHookResult> = defineAsHook<SwitchHookResult>({
  name: 'as-field-switch',
  setup: (def) => setupFieldSwitch(def),
  projectHandle(captured) {
    return captured as unknown as SwitchHookResult;
  },
});

export default definePrototype({
  name: 'base-field-switch',
  setup(def) {
    return setupFieldSwitch(def).render;
  },
});
