import {
  asAccessible,
  asControlLabel,
  asFocusable,
  asTrigger,
  delay,
  defineAsHook,
  type ActionContext,
  type AsHook,
  type AxisSample,
  type Definition,
  type FocusRequestOptions,
  type Option,
  type Prototype,
  type StateHandle,
} from '@proto.ui/core/authoring';
import type { ExposeMethod, ExposeState } from '@proto.ui/core';
import { SWITCH_CONTEXT, SWITCH_FAMILY } from '../switch/shared';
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

type SwitchHookResult = {
  readonly checked: StateHandle<boolean>;
  readonly disabled: StateHandle<boolean>;
  readonly hovered: StateHandle<boolean>;
  readonly pressed: StateHandle<boolean>;
  readonly percentage: StateHandle<number>;
  readonly dragging: StateHandle<boolean>;
  readonly draggable: StateHandle<boolean>;
  readonly direction: StateHandle<'ltr' | 'rtl'>;
  readonly render: (renderer: {
    el(tag: string, props: Record<string, unknown>, children: unknown[]): unknown;
    slot(): unknown;
  }) => unknown;
  __bindCheckedState(state: unknown): void;
};

function setupFieldSwitch(def: Definition): SwitchHookResult {
  const binding = asOptionalFieldControl() as unknown as Binding;
  const bindingState = binding.authoringState ?? binding.state;
  const accessible = asAccessible();
  def.anatomy.claim(SWITCH_FAMILY, { role: 'root' });
  asTrigger();

  const props = def.props.define({
    checked: { type: 'boolean', optional: true },
    defaultChecked: { type: 'boolean', default: false, empty: 'fallback' },
    draggable: { type: 'boolean', default: false, empty: 'fallback' },
    direction: { type: 'enum', options: ['ltr', 'rtl'], default: 'ltr', empty: 'fallback' },
  }) as unknown as Record<string, StateHandle<unknown>>;

  const checkedLocal = def.state.define<boolean>('__authoring_switchChecked', {
    initialize: (read) => {
      const c = read.get(props.checked) as Option<boolean>;
      return c.kind === 'present' ? c.value : Boolean(read.get(props.defaultChecked));
    },
  });
  const checked = def.derive<boolean>('checked', (read) => {
    const c = read.get(props.checked) as Option<boolean>;
    return c.kind === 'present' ? c.value : read.get(checkedLocal);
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
    initialize: (read) => Boolean(read.get(props.draggable)),
  });
  const direction = def.state.define<'ltr' | 'rtl'>('direction', {
    initialize: (read) => ((read.get(props.direction) as 'ltr' | 'rtl') ?? 'ltr'),
  });
  const axisEpoch = def.state.define<number>('__authoring_switchAxisEpoch', {
    initialize: () => 0,
  });
  const stageSignal = def.state.define<number>('__authoring_switchStage', {
    initialize: () => 0,
  });
  const reportSignal = def.state.define<number>('__authoring_switchReportSignal', {
    initialize: () => 0,
  });

  const focusable = asFocusable();
  focusable.configure({ disabled });

  let active = false;
  let mounted = false;
  let live = true;
  let viewEpoch = 0;
  let interactionEpoch = 0;
  let intentEpoch = 0;
  let accepted = false;
  let startProgress = 0;
  let controlled = false;
  let initialChecked = false;
  let knownChecked = false;
  let lastDisabled = false;
  let unwatchCheckedCore: (() => void) | null = null;
  const watchedTransitions: boolean[] = [];
  const stageQueue: Array<(run: ActionContext) => void> = [];

  const stageDrain = def.action('switchStageDrain', (run) => {
    const next = stageQueue.shift();
    if (next) next(run);
  });
  def.observe(stageSignal, stageDrain);
  const stage = (run: ActionContext, next: (run: ActionContext) => void) => {
    stageQueue.push(next);
    run.set(stageSignal, (run.get(stageSignal) as number) + 1);
  };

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

  let reportSeq = 0;
  let taskEpoch = 0;
  const pendingReports = new Map<
    number,
    { epoch: number; view: number; requireChangeFrom?: boolean }
  >();
  const readyReports: Array<{ epoch: number; view: number; requireChangeFrom?: boolean }> = [];
  const cancelReportTasks = () => {
    taskEpoch++;
    pendingReports.clear();
    readyReports.length = 0;
  };
  const processReport = def.action('switchFieldReport', (run) => {
    const req = readyReports.shift();
    if (
      req &&
      req.epoch === taskEpoch &&
      live &&
      active &&
      viewEpoch === req.view &&
      !run.get(disabled) &&
      !readOnlyOf(run)
    ) {
      if (req.requireChangeFrom === undefined || run.get(checked) !== req.requireChangeFrom)
        reportField(run, 'change');
    }
    if (readyReports.length > 0)
      run.set(reportSignal, (run.get(reportSignal) as number) + 1);
  });
  def.observe(reportSignal, processReport);
  const reportTask = def.task<[number], void>(
    'switchFieldReportTask',
    { policy: 'parallel', lifetime: 'view' },
    async (task, id) => {
      const waited = await task.await(delay, 0);
      if (waited.kind !== 'ok') return;
      const req = pendingReports.get(id);
      if (!req) return;
      pendingReports.delete(id);
      readyReports.push(req);
      task.set(reportSignal, (task.get(reportSignal) as number) + 1);
    }
  );
  const notifyFieldChange = (run: ActionContext, requireChangeFrom?: boolean) => {
    if (!live || !active) return;
    const id = ++reportSeq;
    pendingReports.set(id, { epoch: taskEpoch, view: viewEpoch, requireChangeFrom });
    run.start(reportTask, id);
  };

  const settleProgress = (run: ActionContext) => {
    if (!run.get(dragging)) run.set(percentage, run.get(checked) ? 100 : 0);
  };
  const syncAxisIn = (run: ActionContext) => {
    run.set(draggable, Boolean(run.get(props.draggable)));
    run.set(direction, ((run.get(props.direction) as 'ltr' | 'rtl') ?? 'ltr') as 'ltr' | 'rtl');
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
      cancelReportTasks();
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
    if (ro) cancelReportTasks();
    if (active) invalidatePreviewIn(run, true);
  });

  const syncPropsIn = (run: ActionContext) => {
    if (!active) return;
    const c = run.get(props.checked) as Option<boolean>;
    const nextControlled = c.kind === 'present';
    const prevControlled = controlled;
    let changed = nextControlled !== prevControlled;
    controlled = nextControlled;
    if (nextControlled) {
      if (watchedTransitions.length > 0) {
        while (watchedTransitions.length > 0) {
          const observed = watchedTransitions.shift() as boolean;
          if (observed !== knownChecked) changed = true;
          knownChecked = observed;
          run.set(checkedLocal, observed);
        }
      } else {
        const observed = Boolean(c.value);
        if (observed !== knownChecked) changed = true;
        knownChecked = observed;
        run.set(checkedLocal, observed);
      }
    } else {
      watchedTransitions.length = 0;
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

  const requestCheckedIn = (
    run: ActionContext,
    nextChecked: boolean,
    isCurrent: () => boolean = () => true
  ) => {
    if (
      !live ||
      !active ||
      run.get(disabled) ||
      readOnlyOf(run) ||
      !isCurrent() ||
      nextChecked === run.get(checked)
    )
      return;
    const previousChecked = Boolean(run.get(checked));
    const intent = ++intentEpoch;
    const epoch = ++interactionEpoch;
    const current = (r: ActionContext) =>
      live &&
      active &&
      intentEpoch === intent &&
      !r.get(disabled) &&
      !readOnlyOf(r) &&
      interactionEpoch === epoch &&
      isCurrent();
    if (!controlled) {
      run.set(checkedLocal, nextChecked);
      knownChecked = nextChecked;
    }
    stage(run, (r1) => {
      if (!current(r1)) return;
      settleProgress(r1);
      stage(r1, (r2) => {
        if (!current(r2)) return;
        const reportView = viewEpoch;
        r2.emit(checkedChange, { checked: nextChecked });
        stage(r2, (r3) => {
          if (current(r3)) settleProgress(r3);
          if (live && active && viewEpoch === reportView) {
            if (r3.get(checked) !== previousChecked) {
              reportField(r3, 'sync');
              if (live && active && viewEpoch === reportView) notifyFieldChange(r3);
            } else if (controlled) {
              notifyFieldChange(r3, previousChecked);
            }
          }
        });
      });
    });
  };

  const activateIn = (run: ActionContext, isCurrent: () => boolean = () => true) => {
    if (!live || !active) return;
    const intent = ++intentEpoch;
    const view = viewEpoch;
    run.set(pressed, false);
    stage(run, (r1) => {
      if (!live || !active || viewEpoch !== view || intentEpoch !== intent) return;
      settleProgress(r1);
      stage(r1, (r2) => {
        if (
          !live ||
          !active ||
          viewEpoch !== view ||
          intentEpoch !== intent ||
          !isCurrent() ||
          r2.get(disabled) ||
          readOnlyOf(r2)
        )
          return;
        if (accepted) invalidatePreviewIn(r2, true);
        requestCheckedIn(r2, !r2.get(checked), isCurrent);
      });
    });
  };
  const activateAction = def.action<[], void>('switchActivate', (run) => activateIn(run));

  const applyAxisSample = (run: ActionContext, sample: AxisSample, epoch: number) => {
    if (!accepted) return;
    if (!Number.isFinite(sample.totalX)) {
      invalidatePreviewIn(run, true);
      return;
    }
    const progress = Math.min(1, Math.max(0, startProgress + sample.totalX));
    if (sample.phase === 'end') {
      accepted = false;
      run.set(dragging, false);
      run.set(pressed, false);
      settleProgress(run);
      stage(run, (r1) => {
        if (!live || !active) return;
        if (interactionEpoch !== epoch) return;
        requestCheckedIn(r1, progress >= 0.5);
      });
      return;
    }
    if (run.get(dragging)) run.set(percentage, progress * 100);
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
      const epoch = ++interactionEpoch;
      accepted = true;
      startProgress = run.get(checked) ? 1 : 0;
      run.set(dragging, true);
      stage(run, (r1) => {
        if (
          !live ||
          !active ||
          !accepted ||
          r1.get(disabled) ||
          interactionEpoch !== epoch
        )
          return;
        r1.set(pressed, true);
        stage(r1, (r2) => {
          if (
            !live ||
            !active ||
            !accepted ||
            r2.get(disabled) ||
            interactionEpoch !== epoch
          )
            return;
          applyAxisSample(r2, sample, epoch);
        });
      });
      return;
    }
    applyAxisSample(run, sample, interactionEpoch);
  });

  const resetAction = def.action<[], boolean>('resetValue', (run) => {
    if (!active || !live) return false;
    const view = viewEpoch;
    const intent = ++intentEpoch;
    const ownsView = () => live && active && viewEpoch === view;
    const current = () => ownsView() && intentEpoch === intent;
    cancelReportTasks();
    invalidatePreviewIn(run, false);
    stage(run, (r1) => {
      if (!current()) return;
      const operation = interactionEpoch;
      const settled = () => current() && interactionEpoch === operation;
      if (!controlled) {
        r1.set(checkedLocal, initialChecked);
        knownChecked = initialChecked;
      }
      stage(r1, (r2) => {
        if (!settled()) return;
        settleProgress(r2);
        stage(r2, (r3) => {
          if (!settled()) return;
          reportField(r3, 'sync');
          if (!settled()) return;
          if (controlled) {
            r3.emit(checkedChange, { checked: initialChecked });
            stage(r3, (r4) => {
              if (!settled()) return;
              settleProgress(r4);
              stage(r4, (r5) => {
                if (!settled()) return;
                reportField(r5, 'sync');
              });
            });
          }
        });
      });
    });
    return true;
  });

  const initAction = def.action('switchInit', (run) => {
    active = true;
    mounted = false;
    live = true;
    const c = run.get(props.checked) as Option<boolean>;
    controlled = c.kind === 'present';
    initialChecked = controlled
      ? Boolean(c.value)
      : Boolean(run.get(props.defaultChecked));
    knownChecked = initialChecked;
    watchedTransitions.length = 0;
    lastDisabled = false;
    run.set(checkedLocal, initialChecked);
    syncDisabledIn(run, Boolean(run.get(bindingState.fieldDisabled)));
    settleProgress(run);
    reportField(run, 'sync');
  });
  const mountedAction = def.action('switchMounted', (run) => {
    active = true;
    mounted = true;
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
    mounted = false;
    cancelReportTasks();
    watchedTransitions.length = 0;
    stageQueue.length = 0;
    run.set(hovered, false);
    invalidatePreviewIn(run, false);
  });
  const disposeAction = def.action('switchDispose', () => {
    active = false;
    live = false;
    viewEpoch++;
    mounted = false;
    cancelReportTasks();
    watchedTransitions.length = 0;
    stageQueue.length = 0;
    accepted = false;
    interactionEpoch++;
    if (unwatchCheckedCore) {
      unwatchCheckedCore();
      unwatchCheckedCore = null;
    }
  });

  const focusSelfAction = def.action<[FocusRequestOptions?], void>('focusSelf', (run, options) => {
    if (run.get(disabled)) return;
    if (options !== undefined) run.focusSelf(options);
    else run.focusSelf();
  });
  const focusReportAction = def.action('switchFocusReport', (run) => {
    if (!active) return;
    reportField(run, Boolean(run.get(focusable.focused)) ? 'sync' : 'blur');
  });

  const checkedChange = def.expose.event<{ checked: boolean }>('checkedChange');

  def.context.provide(SWITCH_CONTEXT, (read) => ({
    checked: read.get(checked),
    disabled: read.get(disabled),
    percentage: read.get(percentage),
    pressed: read.get(pressed),
    dragging: read.get(dragging),
    draggable: read.get(draggable),
    direction: read.get(direction) === 'rtl' ? 'rtl' : 'ltr',
  }));

  const axisDisabled = def.derive<boolean>('axisDisabled', (read) =>
    !live || Boolean(read.get(disabled)) || !read.get(draggable)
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
        !read.get(disabled) && Boolean(read.get(focusable.focused)) && event.key === ' ',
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

  def.observe([props.checked] as never, syncPropsAction);
  def.observe(bindingState.fieldDisabled, syncDisabledAction);
  def.observe(bindingState.fieldReadOnly, readOnlyWatchAction);
  def.observe([props.draggable, props.direction] as never, syncInteractionPropsAction);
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
    __bindCheckedState(state: unknown) {
      if (unwatchCheckedCore) return;
      const candidate = state as { watch?: (cb: (run: unknown, event: unknown) => void) => () => void };
      if (typeof candidate?.watch !== 'function') return;
      unwatchCheckedCore = candidate.watch((_run, event) => {
        if (!active || !live || !controlled) return;
        const ev = event as { type?: string; next?: boolean } | null | undefined;
        if (ev?.type === 'next') watchedTransitions.push(Boolean(ev.next));
      });
    },
  };
}

export const asFieldSwitch: AsHook<SwitchHookResult> = defineAsHook<SwitchHookResult>({
  name: 'as-field-switch',
  setup: (def) => setupFieldSwitch(def),
  projectHandle(captured, result: SwitchHookResult | null = null) {
    return {
      stateHandles: captured.stateHandles,
      getState: captured.getState,
      getMethod: captured.getMethod,
      getAsHookHandle: captured.getAsHookHandle,
      render: (renderer: Parameters<SwitchHookResult['render']>[0]) => {
        result?.__bindCheckedState?.(captured.stateHandles?.checked);
        return result ? result.render(renderer) : renderer.slot();
      },
    } as unknown as SwitchHookResult;
  },
});

const fieldSwitch = {
  name: 'base-field-switch',
  modules: (asFieldSwitch as unknown as { modules?: readonly unknown[] }).modules,
  setup() {
    const result = asFieldSwitch() as unknown as SwitchHookResult;
    return result.render;
  },
} as unknown as Prototype<FieldSwitchProps, FieldSwitchExposes>;

export default fieldSwitch;
