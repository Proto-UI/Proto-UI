import {
  asAccessible,
  asControlLabel,
  asFocusable,
  asTrigger,
  delay,
  type ActionContext,
  type Definition,
  type FocusRequestOptions,
  type Option,
  type PressCommitFacts,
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

export type CheckboxRootSetupOptions = Readonly<{ fieldBinding?: boolean }>;

export type CheckboxHookResult = {
  readonly checked: StateHandle<boolean>;
  readonly indeterminate: StateHandle<boolean>;
  readonly disabled: StateHandle<boolean>;
  readonly readOnly: StateHandle<boolean>;
  readonly required: StateHandle<boolean>;
  readonly hovered: StateHandle<boolean>;
  readonly pressed: StateHandle<boolean>;
  readonly render: (renderer: {
    el(tag: string, props: Record<string, unknown>, children: unknown[]): unknown;
    slot(): unknown;
  }) => unknown;
  __bindCheckedState(state: unknown): void;
};

/** One semantic owner. Field registration is an explicit definition-time composition. */
export function setupCheckboxRoot(
  def: Definition,
  options: CheckboxRootSetupOptions = {}
): CheckboxHookResult {
  const fieldBinding = options.fieldBinding === true;
  const binding = fieldBinding ? (asOptionalFieldControl() as unknown as Binding) : null;
  const bindingState = binding ? (binding.authoringState ?? binding.state) : null;
  const accessible = asAccessible();
  def.anatomy.claim(CHECKBOX_FAMILY, { role: 'root' });
  asTrigger();

  const propsSpec: Record<string, unknown> = {
    checked: { type: 'boolean', optional: true },
    defaultChecked: { type: 'boolean', default: false, empty: 'fallback' },
    indeterminate: { type: 'boolean', optional: true },
    defaultIndeterminate: { type: 'boolean', default: false, empty: 'fallback' },
  };
  if (!binding) {
    propsSpec.disabled = { type: 'boolean', default: false, empty: 'fallback' };
    propsSpec.readOnly = { type: 'boolean', default: false, empty: 'fallback' };
    propsSpec.required = { type: 'boolean', default: false, empty: 'fallback' };
  }
  const props = def.props.define(propsSpec as never) as unknown as Record<
    string,
    StateHandle<unknown>
  >;

  const checkedLocal = def.state.define<boolean>('__authoring_checkboxChecked', {
    initialize: (read) => {
      const c = read.get(props.checked) as Option<boolean>;
      return c.kind === 'present' ? c.value : Boolean(read.get(props.defaultChecked));
    },
  });
  const indeterminateLocal = def.state.define<boolean>('__authoring_checkboxIndeterminate', {
    initialize: (read) => {
      const i = read.get(props.indeterminate) as Option<boolean>;
      return i.kind === 'present' ? i.value : Boolean(read.get(props.defaultIndeterminate));
    },
  });
  const checked = def.derive<boolean>('checked', (read) => {
    const c = read.get(props.checked) as Option<boolean>;
    return c.kind === 'present' ? c.value : read.get(checkedLocal);
  });
  const indeterminate = def.derive<boolean>('indeterminate', (read) => {
    const i = read.get(props.indeterminate) as Option<boolean>;
    return i.kind === 'present' ? i.value : read.get(indeterminateLocal);
  });
  const disabled = def.derive<boolean>('disabled', (read) =>
    binding
      ? Boolean(read.get(bindingState!.fieldDisabled))
      : Boolean(read.get(props.disabled))
  );
  const readOnly = def.derive<boolean>('readOnly', (read) =>
    binding
      ? Boolean(read.get(bindingState!.fieldReadOnly))
      : Boolean(read.get(props.readOnly))
  );
  const required = def.derive<boolean>('required', (read) =>
    binding
      ? Boolean(read.get(bindingState!.fieldRequired))
      : Boolean(read.get(props.required))
  );
  const hovered = def.state.define<boolean>('hovered', { initialize: () => false });
  const pressed = def.state.define<boolean>('pressed', { initialize: () => false });
  const checkedA11y = def.derive<'true' | 'false' | 'mixed'>('checkedA11y', (read) =>
    read.get(indeterminate) ? 'mixed' : read.get(checked) ? 'true' : 'false'
  );
  const stageSignal = def.state.define<number>('__authoring_checkboxStage', {
    initialize: () => 0,
  });
  const reportSignal = def.state.define<number>('__authoring_checkboxReportSignal', {
    initialize: () => 0,
  });

  const focusable = asFocusable();
  focusable.configure({ disabled });

  accessible.role('checkbox');
  accessible.nameFromContent();
  accessible.state('checked', checkedA11y);
  if (!binding) {
    accessible.state('disabled', disabled);
    accessible.state('readOnly', readOnly);
    accessible.state('required', required);
  }

  const checkedChange = def.expose.event<{ checked: boolean; indeterminate: boolean }>(
    'checkedChange'
  );
  const indeterminateChange = def.expose.event<{ indeterminate: boolean }>(
    'indeterminateChange'
  );

  def.context.provide(CHECKBOX_CONTEXT, (read) => ({
    checked: read.get(checked),
    indeterminate: read.get(indeterminate),
    disabled: read.get(disabled),
  }));

  let active = false;
  let mounted = false;
  let viewEpoch = 0;
  let operationEpoch = 0;
  let checkedOwnerEpoch = 0;
  let controlledChecked = false;
  let controlledIndeterminate = false;
  let initialChecked = false;
  let initialIndeterminate = false;
  let knownChecked = false;
  let lastPolicyDisabled = false;
  let lastPolicyReadOnly = false;
  let unwatchCheckedCore: (() => void) | null = null;
  const watchedTransitions: boolean[] = [];
  const stageQueue: Array<(run: ActionContext) => void> = [];

  const stageDrain = def.action('checkboxStageDrain', (run) => {
    const next = stageQueue.shift();
    if (next) next(run);
  });
  def.observe(stageSignal, stageDrain);
  const stage = (run: ActionContext, next: (run: ActionContext) => void) => {
    stageQueue.push(next);
    run.set(stageSignal, (run.get(stageSignal) as number) + 1);
  };

  const isCurrent = (view: number, operation: number) =>
    active && viewEpoch === view && operationEpoch === operation;

  const readOnlyOf = (run: ActionContext) =>
    binding ? Boolean(run.get(bindingState!.fieldReadOnly)) : Boolean(run.get(props.readOnly));

  const reportField = (run: ActionContext, reason: 'sync' | 'change' | 'blur' = 'sync') => {
    if (binding && active)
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
    if (!binding || !active || !mounted || !binding.fieldContext) return false;
    const consumed = run.get(binding.fieldContext as never) as { kind?: string } | null | undefined;
    return consumed?.kind === 'some';
  };

  let reportEpoch = 0;
  let pendingReportEpoch = -1;
  let pendingReportBefore: boolean | undefined;
  const processReport = def.action('checkboxFieldReport', (run) => {
    const epoch = pendingReportEpoch;
    pendingReportEpoch = -1;
    if (epoch !== reportEpoch || !available(run)) return;
    const initial = pendingReportBefore;
    pendingReportBefore = undefined;
    if (!available(run)) return;
    reportField(run, Boolean(run.get(checked)) !== initial ? 'change' : 'sync');
  });
  def.observe(reportSignal, processReport);
  const reportTask = def.task<[number], void>(
    'checkboxFieldReportTask',
    { policy: 'latest', lifetime: 'view' },
    async (task, epoch) => {
      const waited = await task.await(delay, 0);
      if (waited.kind !== 'ok') return;
      pendingReportEpoch = epoch;
      task.set(reportSignal, (task.get(reportSignal) as number) + 1);
    }
  );
  const cancelReports = () => {
    reportEpoch++;
    pendingReportBefore = undefined;
    pendingReportEpoch = -1;
  };
  const scheduleReports = (run: ActionContext, initial: boolean) => {
    if (!available(run)) return;
    pendingReportBefore ??= initial;
    const epoch = ++reportEpoch;
    run.start(reportTask, epoch);
  };

  const syncPolicyIn = (run: ActionContext) => {
    if (!active) return;
    const nextDisabled = Boolean(run.get(disabled));
    const nextReadOnly = Boolean(run.get(readOnly));
    if (nextDisabled !== lastPolicyDisabled || nextReadOnly !== lastPolicyReadOnly) {
      operationEpoch++;
      cancelReports();
    }
    lastPolicyDisabled = nextDisabled;
    lastPolicyReadOnly = nextReadOnly;
    const view = viewEpoch;
    const operation = operationEpoch;
    if (nextDisabled || nextReadOnly) {
      run.set(pressed, false);
      if (!isCurrent(view, operation)) return;
    }
    if (nextDisabled) run.set(hovered, false);
    if (isCurrent(view, operation)) reportField(run, 'sync');
  };
  const syncPolicyAction = def.action('checkboxSyncPolicy', (run) => syncPolicyIn(run));

  const syncOwnerIn = (run: ActionContext) => {
    if (!active) return;
    const c = run.get(props.checked) as Option<boolean>;
    const i = run.get(props.indeterminate) as Option<boolean>;
    const nextControlledChecked = c.kind === 'present';
    const nextControlledIndeterminate = i.kind === 'present';
    if (nextControlledChecked) {
      if (watchedTransitions.length > 0) {
        while (watchedTransitions.length > 0) {
          const observed = watchedTransitions.shift() as boolean;
          if (observed !== knownChecked) checkedOwnerEpoch++;
          knownChecked = observed;
          run.set(checkedLocal, observed);
        }
      } else {
        const observed = Boolean(c.value);
        if (observed !== knownChecked) checkedOwnerEpoch++;
        knownChecked = observed;
        run.set(checkedLocal, observed);
      }
    } else {
      watchedTransitions.length = 0;
      knownChecked = Boolean(run.get(checkedLocal));
    }
    controlledChecked = nextControlledChecked;
    if (nextControlledIndeterminate) {
      run.set(indeterminateLocal, Boolean(i.value));
    }
    controlledIndeterminate = nextControlledIndeterminate;
    reportField(run, 'sync');
  };
  const syncOwnerAction = def.action('checkboxSyncOwner', (run) => syncOwnerIn(run));

  const startActivate = (run: ActionContext, key?: string) => {
    if (!active || !mounted) return;
    const view = viewEpoch;
    const operation = ++operationEpoch;
    const live = () => active && mounted && viewEpoch === view && operationEpoch === operation;
    run.set(pressed, false);
    stage(run, (r1) => {
      if (!live() || r1.get(disabled) || readOnlyOf(r1) || key === 'Enter') return;
      const before = Boolean(r1.get(checked));
      const owner = checkedOwnerEpoch;
      const mixed = Boolean(r1.get(indeterminate));
      const continueAfterMixed = (r: ActionContext) => {
        if (!live() || r.get(disabled) || readOnlyOf(r)) return;
        if (mixed && checkedOwnerEpoch !== owner) {
          reportField(r, 'sync');
          if (live()) scheduleReports(r, before);
          return;
        }
        const next = !before;
        if (!controlledChecked) {
          r.set(checkedLocal, next);
          knownChecked = next;
        }
        stage(r, (rEmit) => {
          if (!live()) return;
          rEmit.emit(checkedChange, {
            checked: next,
            indeterminate: mixed ? false : Boolean(rEmit.get(indeterminate)),
          });
          stage(rEmit, (rAfter) => {
            if (!live()) return;
            reportField(rAfter, 'sync');
            if (live()) scheduleReports(rAfter, before);
          });
        });
      };
      if (mixed) {
        if (!controlledIndeterminate) r1.set(indeterminateLocal, false);
        stage(r1, (rMixed) => {
          if (!live() || rMixed.get(disabled) || readOnlyOf(rMixed)) return;
          rMixed.emit(indeterminateChange, { indeterminate: false });
          stage(rMixed, (rAfterMixed) => continueAfterMixed(rAfterMixed));
        });
      } else {
        continueAfterMixed(r1);
      }
    });
  };

  const activateAction = def.action<[], void>('checkboxActivate', (run) => {
    startActivate(run);
  });
  const pressCommitAction = def.action<[PressCommitFacts], void>(
    'checkboxPressCommit',
    (run, facts) => {
      startActivate(run, facts?.key);
    }
  );

  const resetAction = def.action<[], boolean>('resetValue', (run) => {
    if (!active || !mounted) return false;
    const view = viewEpoch;
    const operation = ++operationEpoch;
    const owner = checkedOwnerEpoch;
    const live = () =>
      active &&
      mounted &&
      viewEpoch === view &&
      operationEpoch === operation &&
      checkedOwnerEpoch === owner;
    cancelReports();
    run.set(pressed, false);
    stage(run, (r1) => {
      if (!live()) return;
      if (!controlledChecked) {
        r1.set(checkedLocal, initialChecked);
        knownChecked = initialChecked;
      }
      stage(r1, (r2) => {
        if (!live()) return;
        if (!controlledIndeterminate) r2.set(indeterminateLocal, initialIndeterminate);
        stage(r2, (r3) => {
          if (!live()) return;
          reportField(r3, 'sync');
          if (!live()) return;
          if (controlledIndeterminate) {
            r3.emit(indeterminateChange, { indeterminate: initialIndeterminate });
            stage(r3, (r4) => {
              if (!live()) return;
              if (controlledChecked)
                r4.emit(checkedChange, {
                  checked: initialChecked,
                  indeterminate: initialIndeterminate,
                });
            });
          } else if (controlledChecked) {
            r3.emit(checkedChange, {
              checked: initialChecked,
              indeterminate: initialIndeterminate,
            });
          }
        });
      });
    });
    return true;
  });

  const retireLocal = () => {
    cancelReports();
    operationEpoch++;
    viewEpoch++;
    mounted = false;
    active = false;
    watchedTransitions.length = 0;
    stageQueue.length = 0;
  };

  const initAction = def.action('checkboxInit', (run) => {
    active = true;
    mounted = false;
    const c = run.get(props.checked) as Option<boolean>;
    const i = run.get(props.indeterminate) as Option<boolean>;
    controlledChecked = c.kind === 'present';
    controlledIndeterminate = i.kind === 'present';
    initialChecked = controlledChecked
      ? Boolean(c.value)
      : Boolean(run.get(props.defaultChecked));
    initialIndeterminate = controlledIndeterminate
      ? Boolean(i.value)
      : Boolean(run.get(props.defaultIndeterminate));
    knownChecked = initialChecked;
    watchedTransitions.length = 0;
    lastPolicyDisabled = false;
    lastPolicyReadOnly = false;
    run.set(checkedLocal, initialChecked);
    run.set(indeterminateLocal, initialIndeterminate);
    syncPolicyIn(run);
  });
  const mountedAction = def.action('checkboxMounted', (run) => {
    active = true;
    mounted = true;
    syncOwnerIn(run);
    if (!active) return;
    syncPolicyIn(run);
  });
  const unmountedAction = def.action('checkboxUnmounted', (run) => {
    retireLocal();
    run.set(hovered, false);
    run.set(pressed, false);
  });
  const disposeAction = def.action('checkboxDispose', () => {
    retireLocal();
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

  const focusReportAction = def.action('checkboxFocusReport', (run) => {
    if (!active) return;
    reportField(run, Boolean(run.get(focusable.focused)) ? 'sync' : 'blur');
  });

  if (binding) {
    def.observe(
      [
        bindingState!.fieldDisabled,
        bindingState!.fieldReadOnly,
        bindingState!.fieldRequired,
      ] as never,
      syncPolicyAction
    );
    def.observe(focusable.focused, focusReportAction);
  } else {
    def.observe([props.disabled, props.readOnly, props.required] as never, syncPolicyAction);
  }
  def.observe([props.checked, props.indeterminate] as never, syncOwnerAction);

  def.lifecycle.onCreated(initAction);
  def.lifecycle.onMounted(mountedAction);
  def.lifecycle.onUnmounted(unmountedAction);
  def.lifecycle.onBeforeDispose(disposeAction);

  def.event.on('press.commit', pressCommitAction);
  asControlLabel().target(activateAction, fieldBinding ? FIELD_LABEL_PAIR : undefined);
  def.event.onGlobal(
    'key.down',
    def.action('checkboxKeyDown', () => {}),
    {
      preventDefault: (read, event) =>
        !read.get(disabled) && Boolean(read.get(focusable.focused)) && event.key === ' ',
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
    if (active) run.set(pressed, false);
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
    __bindCheckedState(state: unknown) {
      if (unwatchCheckedCore) return;
      const candidate = state as { watch?: (cb: (run: unknown, event: unknown) => void) => () => void };
      if (typeof candidate?.watch !== 'function') return;
      unwatchCheckedCore = candidate.watch((_run, event) => {
        if (!active || !mounted || !controlledChecked) return;
        const ev = event as { type?: string; next?: boolean } | null | undefined;
        if (ev?.type === 'next') watchedTransitions.push(Boolean(ev.next));
      });
    },
  };
}
