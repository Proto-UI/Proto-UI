import {
  defineAsHook,
  definePrototype,
  delay,
  type DefHandle,
  type ExposeMethod,
  type ExposeState,
  type RunHandle,
} from '@proto.ui/core';
import { asAccessible, asAxisInput, asControlLabel, asFocusable, asTrigger } from '@proto.ui/hooks';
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

function setupFieldSwitch(def: DefHandle<FieldSwitchProps, FieldSwitchExposes>): void {
  const binding = asOptionalFieldControl();
  const accessible = asAccessible();
  def.anatomy.claim(SWITCH_FAMILY, { role: 'root' });
  asTrigger();

  def.props.define({
    checked: { type: 'boolean', empty: 'fallback' },
    defaultChecked: { type: 'boolean', empty: 'fallback' },
    disabled: { type: 'boolean', empty: 'fallback' },
    draggable: { type: 'boolean', empty: 'fallback' },
    direction: { type: 'enum', options: ['ltr', 'rtl'], empty: 'fallback' },
  });
  def.props.setDefaults({
    defaultChecked: false,
    disabled: false,
    draggable: false,
    direction: 'ltr',
  });

  const checked = def.state.bool('checked', false);
  const disabled = def.state.bool('disabled', false);
  const hovered = def.state.bool('hovered', false);
  const pressed = def.state.bool('pressed', false);
  const percentage = def.state.numberRange('percentage', 0, { min: 0, max: 100 });
  const dragging = def.state.bool('dragging', false);
  const draggable = def.state.bool('draggable', false);
  const direction = def.state.string('direction', 'ltr');

  const axis = asAxisInput<FieldSwitchProps>();
  axis.configure({
    anatomy: SWITCH_FAMILY,
    inputRole: 'root',
    geometryRole: 'root',
    travelRole: 'thumb',
  });

  const focusable = asFocusable<FieldSwitchProps>();
  focusable.configure({ disabled: false });
  const focused = focusable.focused;
  const focusVisible = focusable.focusVisible;

  def.expose.state('checked', checked);
  def.expose.state('disabled', disabled);
  def.expose.state('hovered', hovered);
  def.expose.state('focused', focused);
  def.expose.state('focusVisible', focusVisible);
  def.expose.state('pressed', pressed);
  def.expose.state('percentage', percentage);
  def.expose.state('dragging', dragging);
  def.expose.method('focusSelf', (options) => {
    if (disabled.get()) return;
    focusable.focusSelf(options);
  });
  def.expose.event('checkedChange', { payload: 'json' });

  accessible.role('switch');
  accessible.nameFromContent();
  accessible.state('checked', checked);
  accessible.state('disabled', disabled);
  accessible.action('activate', { event: 'checkedChange' });

  def.context.provide(SWITCH_CONTEXT as never, {
    checked: false,
    disabled: false,
    percentage: 0,
    pressed: false,
    dragging: false,
    draggable: false,
    direction: 'ltr',
  });

  let controlled = false;
  let initialChecked = false;
  let accepted = false;
  let startProgress = 0;
  let live = true;
  let interactionEpoch = 0;
  let intentEpoch = 0;
  let currentRun: RunHandle<FieldSwitchProps> | null = null;
  let viewEpoch = 0;
  const reportTasks = new Set<{ cancel(): void }>();
  const readOnly = () => binding.state.fieldReadOnly.get();

  const reportField = (reason: 'sync' | 'change' | 'blur' = 'sync') => {
    if (!live || !currentRun) return;
    binding.report({ value: checked.get(), focused: focused.get(), composing: false, reason });
  };
  const cancelReportTasks = () => {
    for (const task of reportTasks) task.cancel();
    reportTasks.clear();
  };
  const retireField = () => {
    currentRun = null;
    viewEpoch++;
    cancelReportTasks();
  };
  const notifyFieldChange = (requireChangeFrom?: boolean) => {
    if (!live || !currentRun) return;
    const epoch = viewEpoch;
    const task = delay(0, () => {
      reportTasks.delete(task);
      if (!currentRun || !live || epoch !== viewEpoch || disabled.get() || readOnly()) return;
      if (requireChangeFrom !== undefined && checked.get() === requireChangeFrom) return;
      reportField('change');
    });
    reportTasks.add(task);
  };

  const publishContext = (run: RunHandle<FieldSwitchProps>) => {
    const epoch = interactionEpoch;
    if (!dragging.get()) percentage.set(checked.get() ? 100 : 0, 'reason: switch settled progress');
    if (interactionEpoch !== epoch) return false;
    run.context.update(SWITCH_CONTEXT as never, {
      checked: !!checked.get(),
      disabled: !!disabled.get(),
      percentage: percentage.get(),
      pressed: pressed.get(),
      dragging: dragging.get(),
      draggable: draggable.get(),
      direction: direction.get() === 'rtl' ? 'rtl' : 'ltr',
    });
    return interactionEpoch === epoch;
  };

  const syncAxis = (run: RunHandle<FieldSwitchProps>) => {
    draggable.set(!!run.props.get().draggable, 'reason: switch drag policy');
    direction.set(run.props.get().direction ?? 'ltr', 'reason: switch direction');
    axis.sync({
      axis: 'horizontal',
      direction: run.props.get().direction ?? 'ltr',
      activation: 'directional',
      contactBasis: 'cancel-on-extent-change',
      disabled: !live || disabled.get() || !draggable.get(),
      readOnly: readOnly(),
      reverse: false,
    });
  };
  const clearPreview = (run: RunHandle<FieldSwitchProps>) => {
    const epoch = interactionEpoch;
    accepted = false;
    dragging.set(false, 'reason: switch preview ended');
    if (interactionEpoch !== epoch) return false;
    pressed.set(false, 'reason: switch preview ended');
    if (interactionEpoch !== epoch) return false;
    return publishContext(run);
  };
  const invalidatePreview = (run: RunHandle<FieldSwitchProps>, rearm = true) => {
    interactionEpoch++;
    accepted = false;
    axis.sync({ disabled: true });
    clearPreview(run);
    if (rearm) syncAxis(run);
  };
  const clearTransientInteraction = (reason: string) => {
    hovered.set(false, reason);
    pressed.set(false, reason);
  };
  const syncDisabled = (run: RunHandle<FieldSwitchProps>, nextDisabled: boolean) => {
    if (nextDisabled !== disabled.get()) intentEpoch++;
    disabled.set(nextDisabled, 'reason: switch root sync disabled');
    focusable.setDisabled(nextDisabled);
    if (nextDisabled) {
      cancelReportTasks();
      invalidatePreview(run, false);
      clearTransientInteraction('reason: switch root disabled => reset transient interaction');
    }
    syncAxis(run);
    publishContext(run);
  };

  binding.state.fieldDisabled.watch(() => {
    if (currentRun) syncDisabled(currentRun, binding.state.fieldDisabled.get());
  });
  binding.state.fieldReadOnly.watch((_, event) => {
    intentEpoch++;
    if (event.type === 'next' && event.next) cancelReportTasks();
    if (currentRun) invalidatePreview(currentRun);
  });
  focused.watch((_, event) => {
    if (event.type === 'next') reportField(event.next ? 'sync' : 'blur');
  });

  def.lifecycle.onCreated((run) => {
    currentRun = run;
    controlled = run.props.isProvided('checked');
    initialChecked = controlled ? !!run.props.get().checked : !!run.props.get().defaultChecked;
    checked.set(initialChecked, 'reason: switch root initialize checked');
    syncDisabled(run, binding.state.fieldDisabled.get());
    publishContext(run);
    reportField();
  });

  def.lifecycle.onMounted((run) => {
    currentRun = run;
    live = true;
    syncAxis(run);
    publishContext(run);
    reportField();
  });

  def.props.watch(['checked'], (run, next) => {
    const nextControlled = run.props.isProvided('checked');
    const changed =
      nextControlled !== controlled || (nextControlled && !!next.checked !== checked.get());
    controlled = nextControlled;
    if (changed) intentEpoch++;
    if (controlled) checked.set(!!next.checked, 'reason: switch root controlled checked sync');
    if (changed) invalidatePreview(run);
    else publishContext(run);
    reportField();
  });

  def.props.watch(['disabled'], (run) => {
    syncDisabled(run, binding.state.fieldDisabled.get());
  });

  def.props.watch(['draggable', 'direction'], (run) => {
    intentEpoch++;
    invalidatePreview(run);
    publishContext(run);
  });

  def.lifecycle.onUnmounted((run) => {
    retireField();
    live = false;
    hovered.set(false, 'reason: switch root unmounted => hovered');
    invalidatePreview(run, false);
  });

  def.lifecycle.onBeforeDispose(() => {
    retireField();
    live = false;
    accepted = false;
    interactionEpoch++;
  });

  def.event.onGlobal('key.down', (_run, ev) => {
    if (disabled.get() || !focused.get() || ev?.key !== ' ') return;
    ev.control.requestDefaultActionPrevention({
      reason: 'switch.space-activation',
      source: 'base-field-switch',
    });
  });

  def.event.on('pointer.enter', () => {
    if (disabled.get()) return;
    hovered.set(true, 'reason: switch root pointer.enter => hovered');
  });
  def.event.on('pointer.leave', (run) => {
    hovered.set(false, 'reason: switch root pointer.leave => hovered');
    if (dragging.get()) return;
    pressed.set(false, 'reason: switch root pointer.leave => pressed');
    publishContext(run);
  });
  const cancelTransientPointer = (run: RunHandle<FieldSwitchProps>) => {
    if (accepted) return;
    hovered.set(false, 'reason: switch root pointer.cancel => hovered');
    pressed.set(false, 'reason: switch root pointer.cancel => pressed');
    publishContext(run);
  };
  def.event.on('pointer.cancel', cancelTransientPointer);
  def.event.on('press.cancel', cancelTransientPointer);

  def.event.on('pointer.down', (run) => {
    if (disabled.get() || readOnly()) return;
    intentEpoch++;
    pressed.set(true, 'reason: switch root pointer.down => pressed');
    publishContext(run);
  });
  def.event.on('pointer.up', (run) => {
    if (accepted) return;
    pressed.set(false, 'reason: switch root pointer.up => pressed');
    publishContext(run);
  });

  const requestChecked = (
    run: RunHandle<FieldSwitchProps>,
    nextChecked: boolean,
    isCurrent: () => boolean = () => true
  ) => {
    if (!live || disabled.get() || readOnly() || !isCurrent() || nextChecked === checked.get())
      return;
    const previousChecked = checked.get();
    const intent = ++intentEpoch;
    const epoch = ++interactionEpoch;
    const current = () =>
      live &&
      intentEpoch === intent &&
      !disabled.get() &&
      !readOnly() &&
      interactionEpoch === epoch &&
      isCurrent();
    if (!controlled) checked.set(nextChecked, 'reason: switch accepted checked request');
    if (!current()) return;
    publishContext(run);
    if (!current()) return;
    const reportRun = currentRun;
    const reportEpoch = viewEpoch;
    run.expose.emit('checkedChange', { checked: nextChecked });
    if (current()) publishContext(run);
    if (live && currentRun === reportRun && viewEpoch === reportEpoch) {
      if (checked.get() !== previousChecked) {
        reportField();
        if (live && currentRun === reportRun && viewEpoch === reportEpoch) notifyFieldChange();
      } else if (controlled) {
        notifyFieldChange(previousChecked);
      }
    }
  };

  const activate = (run: RunHandle<FieldSwitchProps>, isCurrent: () => boolean = () => true) => {
    const intent = ++intentEpoch;
    const view = viewEpoch;
    pressed.set(false, 'reason: switch root press.commit => pressed');
    if (!live || currentRun !== run || viewEpoch !== view || intentEpoch !== intent) return;
    publishContext(run);
    if (disabled.get() || readOnly() || !isCurrent()) return;
    if (accepted) invalidatePreview(run);
    requestChecked(run, !checked.get(), isCurrent);
  };

  axis.on((run, sample) => {
    if (!live) return;
    if (sample.phase === 'cancel') {
      interactionEpoch++;
      hovered.set(false, 'reason: switch axis cancel => hovered');
      clearPreview(run);
      return;
    }
    if (sample.phase === 'start') {
      if (disabled.get() || readOnly() || !draggable.get()) return;
      intentEpoch++;
      const epoch = ++interactionEpoch;
      accepted = true;
      startProgress = checked.get() ? 1 : 0;
      dragging.set(true, 'reason: switch accepted directional input');
      if (!live || !accepted || disabled.get() || interactionEpoch !== epoch) return;
      pressed.set(true, 'reason: switch active drag');
      if (!live || !accepted || disabled.get() || interactionEpoch !== epoch) return;
    }
    if (!accepted) return;
    if (!Number.isFinite(sample.totalDelta)) {
      invalidatePreview(run);
      return;
    }
    const progress = Math.min(1, Math.max(0, startProgress + sample.totalDelta));
    if (sample.phase === 'end') {
      const epoch = interactionEpoch;
      clearPreview(run);
      if (epoch === interactionEpoch) requestChecked(run, progress >= 0.5);
      return;
    }
    percentage.set(progress * 100, 'reason: switch drag preview');
    publishContext(run);
  });

  def.event.on('press.commit', (run) => {
    activate(run);
  });

  asControlLabel().target<FieldSwitchProps>((run, request) => {
    if (disabled.get() || !request.isCurrent()) return;
    const isCurrent = () => !disabled.get() && request.isCurrent();
    focusable.focusSelf({ reason: request.source === 'pointer' ? 'pointer' : 'programmatic' });
    if (!isCurrent()) return;
    activate(run, isCurrent);
  }, FIELD_LABEL_PAIR);

  def.expose.method('resetValue', () => {
    const run = currentRun;
    const view = viewEpoch;
    if (!run || !live) return false;
    const intent = ++intentEpoch;
    const ownsView = () => live && currentRun === run && viewEpoch === view;
    const current = () => ownsView() && intentEpoch === intent;
    try {
      cancelReportTasks();
      invalidatePreview(run, false);
      if (!current()) return true;
      const operation = interactionEpoch;
      const settled = () => current() && interactionEpoch === operation;
      if (!controlled) checked.set(initialChecked, 'reason: FieldSwitch reset canonical checked');
      if (!settled() || !publishContext(run)) return true;
      reportField();
      if (!settled()) return true;
      if (controlled) run.expose.emit('checkedChange', { checked: initialChecked });
      if (!settled() || !publishContext(run)) return true;
      reportField();
      return true;
    } finally {
      if (ownsView()) syncAxis(run);
    }
  });
}

export const asFieldSwitch = defineAsHook<
  FieldSwitchProps,
  FieldSwitchExposes,
  FieldSwitchAsHookContract
>({
  name: 'as-field-switch',
  setup: setupFieldSwitch,
});

export default definePrototype<FieldSwitchProps, FieldSwitchExposes>({
  rootSurface: {
    resolution: { kind: 'host' },
    layout: {
      kind: 'explicit',
      targets: {
        react: 'block',
        vue3: 'block',
        vue2: 'block',
        'web-components': 'block',
        gpui: 'box',
        flutter: 'box',
      },
    },
  },
  name: 'base-field-switch',
  setup: setupFieldSwitch,
});
