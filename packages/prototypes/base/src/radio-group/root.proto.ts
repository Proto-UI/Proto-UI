import {
  asAccessible,
  asControlLabel,
  defineAsHook,
  definePrototype,
  delay,
  type ActionContext,
  type AsHook,
  type TemplateNode,
  type Definition,
  type Renderer,
  type StateHandle,
} from '@proto.ui/core/authoring';
import { asOptionalFieldControl } from '../field/control-binding.proto';
import { FIELD_LABEL_PAIR } from '../field/shared';
import {
  getRadioGroupItems,
  RADIO_GROUP_CONTEXT,
  RADIO_GROUP_FAMILY,
  registerRadioGroupCoordinator,
  type RadioGroupContextValue,
  type RadioGroupItemSnapshot,
} from './shared';

function resolveItems(items: readonly RadioGroupItemSnapshot[], value: string, current: string) {
  let selected = '';
  let preferred = '';
  let firstEnabled = '';
  let selectedEnabled = '';
  for (let i = 0; i < items.length; i++) {
    const item = items[i]!;
    if (value !== '' && item.value === value && selected === '') selected = item.instanceId;
    if (item.disabled) continue;
    if (item.instanceId === current) preferred = current;
    if (firstEnabled === '') firstEnabled = item.instanceId;
    if (item.value === value && selectedEnabled === '') selectedEnabled = item.instanceId;
  }
  const fallback = selectedEnabled !== '' ? selectedEnabled : firstEnabled;
  return { selected, preferred, current: preferred !== '' ? preferred : fallback };
}

type BindingHandles = {
  state: {
    fieldDisabled: StateHandle<boolean>;
    fieldReadOnly: StateHandle<boolean>;
  };
  fieldContext: unknown;
  report: (
    report: {
      value: string;
      initialValue?: string;
      focused?: boolean;
      composing?: boolean;
      reason?: 'sync' | 'input' | 'change' | 'blur' | 'compositionend';
    },
    run?: ActionContext
  ) => boolean;
  setPolicy: (
    policy: { disabled?: boolean; readOnly?: boolean; required?: boolean },
    run?: ActionContext
  ) => boolean;
};

export type RadioGroupRootHookResult = {
  value: StateHandle<string>;
  disabled: StateHandle<boolean>;
  readOnly: StateHandle<boolean>;
  focused: StateHandle<boolean>;
  count: StateHandle<number>;
  render: (renderer: Renderer) => TemplateNode | null;
};

export function setupRadioGroupRoot(def: Definition, fieldBinding = false) {
  const binding = fieldBinding
    ? (asOptionalFieldControl() as unknown as BindingHandles & {
        authoringState?: BindingHandles['state'];
      })
    : null;
  const bindingState = fieldBinding ? (binding!.authoringState ?? binding!.state) : null;
  const accessible = asAccessible();
  def.anatomy.claim(RADIO_GROUP_FAMILY, { role: 'root' });
  const props = def.props.define({
    value: { type: 'string', optional: true },
    defaultValue: { type: 'string', default: '', empty: 'fallback' },
    a11yLabel: { type: 'string', default: '', empty: 'fallback' },
  });
  const localPolicy = fieldBinding
    ? null
    : def.props.define({
        disabled: { type: 'boolean', default: false, empty: 'fallback' },
        readOnly: { type: 'boolean', default: false, empty: 'fallback' },
      });
  const value = def.state.define<string>('value', { initialize: () => '' });
  const disabled = def.state.define<boolean>('disabled', { initialize: () => false });
  const readOnly = def.state.define<boolean>('readOnly', { initialize: () => false });
  const focused = def.state.define<boolean>('focused', { initialize: () => false });
  const count = def.state.define<number>('count', { initialize: () => 0 });
  const a11yLabel = def.state.define<string>('a11yLabel', { initialize: () => '' });
  const contextControlled = def.state.define<boolean>('contextControlled', {
    initialize: () => false,
  });
  const contextSelected = def.state.define<string>('contextSelectedId', { initialize: () => '' });
  const contextCurrent = def.state.define<string>('contextCurrentId', { initialize: () => '' });

  def.expose.state('value', value);
  def.expose.state('disabled', disabled);
  def.expose.state('readOnly', readOnly);
  def.expose.state('focused', focused);
  def.expose.state('count', count);
  const valueChange = def.expose.event<{ value: string }>('valueChange');

  const roving = def.view.focusRoving({
    navigation: 'arrow',
    orientation: 'both',
    loop: true,
    entry: 'selected',
  });

  accessible.role('radiogroup');
  accessible.name(a11yLabel);
  if (!fieldBinding) {
    accessible.state('disabled', disabled);
    accessible.state('readOnly', readOnly);
  }

  def.context.provide(
    RADIO_GROUP_CONTEXT,
    (read): RadioGroupContextValue => ({
      value: read.get(value),
      controlled: read.get(contextControlled),
      disabled: read.get(disabled),
      readOnly: read.get(readOnly),
      selectedItemId: read.get(contextSelected),
      currentItemId: read.get(contextCurrent),
    })
  );

  let active = false;
  let mounted = false;
  let viewEpoch = 0;
  let operationEpoch = 0;
  let valueOwnerEpoch = 0;
  let focusEpoch = 0;
  let reportEpoch = 0;
  let reportBefore: string | undefined;
  let initialValue = '';
  let currentPreferenceId = '';
  let requestedCurrentItemId: string | undefined;

  let itemFacts = new Map<string, RadioGroupItemSnapshot | undefined>();
  let unregisterCoordinator: (() => void) | null = null;
  const registerCoordinator = (run: ActionContext) => {
    unregisterCoordinator?.();
    try {
      const roots = run.anatomy.order.partsOf(RADIO_GROUP_FAMILY, 'root');
      const key = roots.length > 0 ? roots.at(0).getExpose('value') : undefined;
      if (typeof key === 'object' && key !== null) {
        unregisterCoordinator = registerRadioGroupCoordinator(key, {
          setCurrent: (id) => {
            requestedCurrentItemId = id;
          },
          setItem: (partId, facts) => {
            itemFacts.set(partId, facts);
          },
          deleteItem: (partId) => {
            itemFacts.set(partId, undefined);
          },
          getItem: (partId) => itemFacts.get(partId),
        });
      }
    } catch (error) {
      const code = (error as { code?: unknown })?.code;
      if (typeof code !== 'string' || code !== 'ANATOMY_CLAIM_INVALID') throw error;
    }
  };

  const live = (view: number, operation: number) =>
    active && viewEpoch === view && operationEpoch === operation;

  const readPolicy = (run: ActionContext) =>
    fieldBinding
      ? {
          disabled: run.get(bindingState!.fieldDisabled),
          readOnly: run.get(bindingState!.fieldReadOnly),
        }
      : {
          disabled: run.get(localPolicy!.disabled),
          readOnly: run.get(localPolicy!.readOnly),
        };

  const available = (run: ActionContext) => {
    if (!fieldBinding || !active || !mounted || typeof binding!.fieldContext === 'undefined') return false;
    const consumed = run.get(binding!.fieldContext as never) as { kind: 'some' | 'none' };
    return consumed.kind === 'some';
  };

  const reportField = (run: ActionContext, reason: 'sync' | 'change' | 'blur' = 'sync') => {
    if (fieldBinding && active)
      binding!.report(
        {
          value: run.get(value),
          focused: run.get(focused),
          composing: false,
          reason,
        },
        run
      );
  };

  const reportSignal = def.state.define<number>('reportSignal', { initialize: () => 0 });
  const focusSignal = def.state.define<number>('focusSignal', { initialize: () => 0 });
  let pendingReportEpoch = -1;
  let pendingFocus: { forcedReason: string; view: number; focus: number } | undefined;
  const processReport = def.action('processRadioGroupReport', (run) => {
    const epoch = pendingReportEpoch;
    pendingReportEpoch = -1;
    if (epoch !== reportEpoch || !available(run)) return;
    const initial = reportBefore;
    if (typeof initial !== 'string') return;
    reportBefore = undefined;
    if (!available(run)) return;
    reportField(run, run.get(value) !== initial ? 'change' : 'sync');
  });
  def.observe(reportSignal, processReport);
  const processFocus = def.action('processRadioGroupFocusSample', (run) => {
    const pending = pendingFocus;
    pendingFocus = undefined;
    if (
      typeof pending === 'undefined' ||
      !active ||
      !mounted ||
      viewEpoch !== pending.view ||
      focusEpoch !== pending.focus
    )
      return;
    const next = readItemFocus(run);
    const reason = pending.forcedReason === '' && run.get(focused) && !next ? 'blur' : 'sync';
    run.set(focused, next);
    if (active && viewEpoch === pending.view) reportField(run, reason);
  });
  def.observe(focusSignal, processFocus);
  const reportTask = def.task<[number], void>(
    'radioGroupFieldReport',
    { policy: 'latest', lifetime: 'view' },
    async (task, epoch) => {
      const waited = await task.await(delay, 0);
      if (waited.kind !== 'ok') return;
      pendingReportEpoch = epoch;
      task.set(reportSignal, task.get(reportSignal) + 1);
    }
  );

  const cancelReports = () => {
    reportEpoch++;
    reportBefore = undefined;
  };

  const scheduleReport = (run: ActionContext, initial: string) => {
    if (!available(run)) return;
    if (typeof reportBefore === 'undefined') reportBefore = initial;
    const epoch = ++reportEpoch;
    run.start(reportTask, epoch);
  };

  const readItemFocus = (run: ActionContext): boolean => {
    try {
      const parts = run.anatomy.order.partsOf(RADIO_GROUP_FAMILY, 'item');
      for (let index = 0; index < parts.length; index += 1) {
        const part = parts.at(index);
        const read = part.getExpose('focused') as { get?: () => boolean } | null | undefined;
        if (read?.get?.() ?? false) return true;
      }
      return false;
    } catch (error) {
      const code = (error as { code?: unknown })?.code;
      if (typeof code === 'string' && code === 'ANATOMY_CLAIM_INVALID') return false;
      throw error;
    }
  };

  const focusTask = def.task<[string, number, number], void>(
    'radioGroupFocusSample',
    { policy: 'latest', lifetime: 'view' },
    async (task, forcedReason, view, focus) => {
      const waited = await task.await(delay, 0);
      if (waited.kind !== 'ok') return;
      pendingFocus = { forcedReason, view, focus };
      task.set(focusSignal, task.get(focusSignal) + 1);
    }
  );

  const sampleFocus = (run: ActionContext, forcedReason?: 'sync') => {
    if (!active || !mounted) return;
    if (!fieldBinding) {
      const view = viewEpoch;
      const next = readItemFocus(run);
      if (active && viewEpoch === view) run.set(focused, next);
      return;
    }
    focusEpoch++;
    const focus = focusEpoch;
    run.start(focusTask, forcedReason ?? '', viewEpoch, focus);
  };

  const publish = (run: ActionContext, preferred?: string): boolean => {
    if (!active) return false;
    const view = viewEpoch;
    const operation = operationEpoch;
    const items = getRadioGroupItems(run);
    if (!live(view, operation)) return false;
    const resolved = resolveItems(
      items,
      run.get(value),
      typeof preferred === 'string' ? preferred : currentPreferenceId
    );
    currentPreferenceId = resolved.preferred;
    run.set(contextControlled, run.get(props.value).kind === 'present');
    run.set(contextSelected, resolved.selected);
    run.set(contextCurrent, run.get(disabled) ? '' : resolved.current);
    run.set(count, items.length);
    return live(view, operation);
  };

  const requestValueAction = def.action<[string], boolean>('requestValue', (run, nextValue) => {
    if (!active || !mounted) return false;
    const startView = viewEpoch;
    const startOperation = operationEpoch;
    const owner = valueOwnerEpoch;
    const wasNoop = nextValue === run.get(value);
    const preferred = requestedCurrentItemId;
    requestedCurrentItemId = undefined;
    // Current-item focus remains independent of value policy, including readonly.
    if (!publish(run, preferred)) return false;
    sampleFocus(run);
    // Focus observers can retire this owner or commit a newer controlled value.
    // A no-op coordination call must never become a value proposal afterward.
    if (!live(startView, startOperation) || valueOwnerEpoch !== owner || wasNoop) return false;
    if (
      run.get(disabled) ||
      run.get(readOnly) ||
      typeof nextValue !== 'string' ||
      nextValue === '' ||
      nextValue === run.get(value)
    )
      return false;
    const items = getRadioGroupItems(run);
    if (!live(startView, startOperation) || valueOwnerEpoch !== owner) return false;
    let matchedId = '';
    for (let i = 0; i < items.length; i++) {
      const item = items[i]!;
      if (item.value !== nextValue) continue;
      if (item.disabled || matchedId !== '') return false;
      matchedId = item.instanceId;
    }
    if (matchedId === '') return false;
    const view = viewEpoch;
    const operation = ++operationEpoch;
    const before = run.get(value);
    const controlled = run.get(props.value).kind === 'present';
    if (!controlled) run.set(value, nextValue);
    if (!live(view, operation) || !publish(run, matchedId)) return false;
    run.emit(valueChange, { value: nextValue });
    if (!live(view, operation)) return false;
    reportField(run, 'sync');
    if (!live(view, operation)) return false;
    scheduleReport(run, before);
    return true;
  });

  const resetValueAction = def.action<[], boolean>('resetValue', (run) => {
    if (!active || !mounted) return false;
    const view = viewEpoch;
    const operation = ++operationEpoch;
    cancelReports();
    focusEpoch++;
    const controlled = run.get(props.value).kind === 'present';
    if (!controlled) run.set(value, initialValue);
    if (!live(view, operation) || !publish(run)) return true;
    reportField(run, 'sync');
    if (live(view, operation) && controlled) run.emit(valueChange, { value: initialValue });
    if (live(view, operation)) sampleFocus(run, 'sync');
    return true;
  });

  const syncPolicyIn = (run: ActionContext) => {
    if (!active) return;
    const policy = readPolicy(run);
    const nextDisabled = policy.disabled;
    const nextReadOnly = policy.readOnly;
    const policyChanged = nextDisabled !== run.get(disabled) || nextReadOnly !== run.get(readOnly);
    if (policyChanged) {
      operationEpoch++;
      cancelReports();
      focusEpoch++;
    }
    const view = viewEpoch;
    const operation = operationEpoch;
    run.set(disabled, nextDisabled);
    if (!live(view, operation)) return;
    run.set(readOnly, nextReadOnly);
    if (!live(view, operation)) return;
    run.set(a11yLabel, run.get(props.a11yLabel));
    if (live(view, operation) && publish(run)) {
      reportField(run, 'sync');
      if (policyChanged && live(view, operation)) sampleFocus(run, 'sync');
    }
  };

  const syncOwnerIn = (run: ActionContext) => {
    if (!active) return;
    const view = viewEpoch;
    const operation = operationEpoch;
    const provided = run.get(props.value);
    if (provided.kind === 'present') {
      const next = provided.value;
      if (next !== run.get(value)) valueOwnerEpoch++;
      run.set(value, next);
    }
    if (live(view, operation) && publish(run)) reportField(run, 'sync');
  };

  const initAction = def.action('initRadioGroupRootAction', (run) => {
    active = true;
    mounted = false;
    const provided = run.get(props.value);
    initialValue = provided.kind === 'present' ? provided.value : run.get(props.defaultValue);
    run.set(value, initialValue);
    registerCoordinator(run);
    syncPolicyIn(run);
  });

  const mountedAction = def.action('mountedRadioGroupRoot', (run) => {
    active = true;
    mounted = true;
    registerCoordinator(run);
    syncOwnerIn(run);
    if (!active || !mounted) return;
    syncPolicyIn(run);
    sampleFocus(run);
  });

  const updatedAction = def.action('updatedRadioGroupRoot', (run) => {
    if (active) publish(run);
  });

  const retireLocal = () => {
    cancelReports();
    focusEpoch++;
    operationEpoch++;
    viewEpoch++;
    mounted = false;
    active = false;
    requestedCurrentItemId = undefined;
    unregisterCoordinator?.();
    unregisterCoordinator = null;
    itemFacts = new Map<string, RadioGroupItemSnapshot | undefined>();
  };

  const unmountedAction = def.action('unmountedRadioGroupRoot', (run) => {
    retireLocal();
    run.set(focused, false);
  });
  const disposeAction = def.action('disposeRadioGroupRoot', () => {
    retireLocal();
  });

  const focusSelfAction = def.action<[], void>('focusSelf', (run) => {
    if (!run.get(disabled)) roving.focusSelected();
  });

  if (fieldBinding)
    asControlLabel().target(
      def.action<[], void>('radioGroupLabelActivate', (run) => {
        if (active && !run.get(disabled)) roving.focusSelected();
      }),
      FIELD_LABEL_PAIR
    );

  def.expose.action('requestValue', requestValueAction);
  def.expose.action('resetValue', resetValueAction);
  def.expose.action(
    'focusFirst',
    def.action<[], void>('focusFirst', () => roving.focusFirst())
  );
  def.expose.action(
    'focusLast',
    def.action<[], void>('focusLast', () => roving.focusLast())
  );
  def.expose.action(
    'focusNext',
    def.action<[], void>('focusNext', () => roving.focusNext())
  );
  def.expose.action(
    'focusPrev',
    def.action<[], void>('focusPrev', () => roving.focusPrev())
  );
  def.expose.action(
    'focusSelected',
    def.action<[], void>('focusSelected', () => roving.focusSelected())
  );
  def.expose.action('focusSelf', focusSelfAction);
  def.expose.action(
    'getCollectionItems',
    def.action<[], readonly Record<string, unknown>[]>('getCollectionItems', (run) => {
      const items = getRadioGroupItems(run);
      return items.map((item, index) => ({
        ...item,
        index,
        total: items.length,
        first: index === 0,
        last: index === items.length - 1,
      }));
    })
  );
  def.expose.action(
    'getCollectionCount',
    def.action<[], number>('getCollectionCount', (run) => getRadioGroupItems(run).length)
  );

  def.lifecycle.onCreated(initAction);
  def.lifecycle.onMounted(mountedAction);
  def.lifecycle.onUpdated(updatedAction);
  def.lifecycle.onUnmounted(unmountedAction);
  def.lifecycle.onBeforeDispose(disposeAction);

  def.anatomy.subscribeParts(RADIO_GROUP_FAMILY, 'item', (run, parts) => {
    if (!active) return;
    const retained = new Map<string, RadioGroupItemSnapshot | undefined>();
    for (let i = 0; i < parts.length; i++) {
      const id = parts.at(i).id();
      const facts = itemFacts.get(id);
      if (typeof facts !== 'undefined') retained.set(id, facts);
    }
    itemFacts = retained;
    publish(run);
    sampleFocus(run);
  });

  const syncPolicyAction = def.action('syncPolicy', (run) => syncPolicyIn(run));
  const syncOwnerAction = def.action('syncOwner', (run) => syncOwnerIn(run));
  def.observe([props.value], syncOwnerAction);
  if (fieldBinding)
    def.observe([bindingState!.fieldDisabled, bindingState!.fieldReadOnly], syncPolicyAction);
  else def.observe([localPolicy!.disabled, localPolicy!.readOnly], syncPolicyAction);
  def.observe([props.a11yLabel], syncPolicyAction);

  return {
    value,
    disabled,
    readOnly,
    focused,
    count,
    render: (renderer: Renderer) => renderer.slot(),
  } satisfies RadioGroupRootHookResult;
}

export const asRadioGroupRoot: AsHook<RadioGroupRootHookResult> =
  defineAsHook<RadioGroupRootHookResult>({
    name: 'as-radio-group-root',
    setup: (def) => setupRadioGroupRoot(def, false),
    projectHandle(captured) {
      return {
        stateHandles: captured.stateHandles,
        getState: captured.getState,
        getMethod: captured.getMethod,
        getAsHookHandle: captured.getAsHookHandle,
        render: (renderer: Renderer) => renderer.slot(),
      } as unknown as RadioGroupRootHookResult;
    },
  });

const radioGroupRoot = definePrototype({
  name: 'base-radio-group-root',
  setup(def) {
    const result = setupRadioGroupRoot(def, false);
    return result.render;
  },
});

export default radioGroupRoot;
