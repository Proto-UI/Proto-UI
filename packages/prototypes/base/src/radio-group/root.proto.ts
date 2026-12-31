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
  readItemFocus,
  RADIO_GROUP_CONTEXT,
  RADIO_GROUP_FAMILY,
  type RadioGroupContextValue,
  type RadioGroupItemSnapshot,
} from './shared';

type CollectionItem = RadioGroupItemSnapshot & {
  index: number;
  total: number;
  first: boolean;
  last: boolean;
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
  const binding = fieldBinding ? asOptionalFieldControl() : undefined;
  const bindingState = binding?.authoringState;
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

  const active = def.state.define<boolean>('__authoring_radioActive', { initialize: () => false });
  const mounted = def.state.define<boolean>('__authoring_radioMounted', {
    initialize: () => false,
  });
  const initialValue = def.state.define<string>('__authoring_radioInitial', {
    initialize: () => '',
  });
  const currentPreferenceId = def.state.define<string>('__authoring_radioCurrent', {
    initialize: () => '',
  });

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

  const available = fieldBinding
    ? (run: ActionContext) =>
        run.get(active) && run.get(mounted) && run.get(binding!.fieldContext).kind === 'some'
    : (_run: ActionContext) => false;

  const reportField = (run: ActionContext, reason: 'sync' | 'change' | 'blur' = 'sync') => {
    if (fieldBinding && run.get(active))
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

  const reportBefore = def.state.define<string>('__authoring_radioBefore', {
    initialize: () => '',
  });
  const reportPending = def.state.define<boolean>('__authoring_radioPending', {
    initialize: () => false,
  });
  const reportSignal = def.state.define<number>('reportSignal', { initialize: () => 0 });
  const focusSignal = def.state.define<number>('focusSignal', { initialize: () => 0 });
  const forceSync = def.state.define<boolean>('__authoring_radioForceSync', {
    initialize: () => false,
  });
  const reportTask = def.task<[], void>(
    'radioGroupFieldReport',
    { policy: 'latest', lifetime: 'view' },
    async (task) => {
      const waited = await task.await(delay, 0);
      if (waited.kind === 'ok') task.set(reportSignal, task.get(reportSignal) + 1);
    }
  );
  const focusTask = def.task<[], void>(
    'radioGroupFocusSample',
    { policy: 'latest', lifetime: 'view' },
    async (task) => {
      const waited = await task.await(delay, 0);
      if (waited.kind === 'ok') task.set(focusSignal, task.get(focusSignal) + 1);
    }
  );
  def.observe(
    reportSignal,
    def.action('processRadioGroupReport', (run) => {
      if (!run.get(reportPending)) return;
      run.set(reportPending, false);
      if (available(run))
        reportField(run, run.get(value) !== run.get(reportBefore) ? 'change' : 'sync');
    })
  );
  def.observe(
    focusSignal,
    def.action('processRadioGroupFocusSample', (run) => {
      if (!run.get(mounted)) return;
      const next = readItemFocus(run);
      const blur = !run.get(forceSync) && run.get(focused) && !next;
      run.set(focused, next);
      reportField(run, blur ? 'blur' : 'sync');
    })
  );
  const cancelReports = (run: ActionContext) => {
    run.cancel(reportTask);
    run.cancel(focusTask);
    run.set(reportPending, false);
  };
  const sampleFocus = (run: ActionContext, sync = false) => {
    if (!run.get(mounted)) return;
    if (fieldBinding) {
      run.set(forceSync, sync);
      run.start(focusTask);
    } else run.set(focused, readItemFocus(run));
  };
  const publish = (run: ActionContext, preferred: string) => {
    const items = run.anatomy.order
      .partsOf(RADIO_GROUP_FAMILY, 'item')
      .where('__collectionActive', true);
    const enabled = items.where('__collectionDisabled', false);
    const next = run.get(value);
    const matches = items.where('__collectionValue', next);
    const selected = next !== '' && matches.length > 0 ? matches.at(0).id() : '';
    const selectedEnabled = enabled.where('__collectionValue', next);
    const fallback =
      selectedEnabled.length > 0
        ? selectedEnabled.at(0).id()
        : enabled.length > 0
          ? enabled.at(0).id()
          : '';
    const current = preferred !== '' && enabled.indexOfId(preferred) >= 0 ? preferred : '';
    run.set(currentPreferenceId, current);
    run.set(contextControlled, run.get(props.value).kind === 'present');
    run.set(contextSelected, selected);
    run.set(contextCurrent, run.get(disabled) ? '' : current !== '' ? current : fallback);
    run.set(count, items.length);
  };
  const refresh = (run: ActionContext) => {
    if (!run.get(active)) return;
    publish(run, run.get(currentPreferenceId));
    sampleFocus(run);
  };
  const requestValueAction = def.action<[string], boolean>('requestValue', (run, nextValue) => {
    if (!run.get(mounted) || run.get(disabled) || run.get(readOnly)) return false;
    const before = run.get(value);
    if (nextValue === '' || nextValue === before) {
      sampleFocus(run);
      return false;
    }
    const matches = run.anatomy.order
      .partsOf(RADIO_GROUP_FAMILY, 'item')
      .where('__collectionActive', true)
      .where('__collectionValue', nextValue);
    if (matches.length !== 1 || matches.at(0).get('__collectionDisabled')) return false;
    if (run.get(props.value).kind !== 'present') run.set(value, nextValue);
    publish(run, matches.at(0).id());
    sampleFocus(run);
    run.emit(valueChange, { value: nextValue });
    reportField(run, 'sync');
    if (available(run)) {
      if (!run.get(reportPending)) run.set(reportBefore, before);
      run.set(reportPending, true);
      run.start(reportTask);
    }
    return true;
  });
  const resetValueAction = def.action<[], boolean>('resetValue', (run) => {
    if (!run.get(mounted)) return false;
    cancelReports(run);
    const controlled = run.get(props.value).kind === 'present';
    const initial = run.get(initialValue);
    if (!controlled) run.set(value, initial);
    publish(run, run.get(currentPreferenceId));
    reportField(run, 'sync');
    if (controlled) run.emit(valueChange, { value: initial });
    sampleFocus(run, true);
    return true;
  });
  const syncPolicyIn = (run: ActionContext) => {
    if (!run.get(active)) return;
    const policy = readPolicy(run);
    const changed = policy.disabled !== run.get(disabled) || policy.readOnly !== run.get(readOnly);
    if (changed) cancelReports(run);
    run.set(disabled, policy.disabled);
    run.set(readOnly, policy.readOnly);
    run.set(a11yLabel, run.get(props.a11yLabel));
    publish(run, run.get(currentPreferenceId));
    reportField(run, 'sync');
    if (changed) sampleFocus(run, true);
  };
  const syncOwnerIn = (run: ActionContext) => {
    if (!run.get(active)) return;
    const provided = run.get(props.value);
    if (provided.kind === 'present') run.set(value, provided.value);
    publish(run, run.get(currentPreferenceId));
    reportField(run, 'sync');
  };
  const initAction = def.action('initRadioGroupRootAction', (run) => {
    run.set(active, true);
    const provided = run.get(props.value);
    const initial = provided.kind === 'present' ? provided.value : run.get(props.defaultValue);
    run.set(initialValue, initial);
    run.set(value, initial);
    syncPolicyIn(run);
  });
  const mountedAction = def.action('mountedRadioGroupRoot', (run) => {
    run.set(active, true);
    run.set(mounted, true);
    syncOwnerIn(run);
    syncPolicyIn(run);
    sampleFocus(run);
  });
  const updatedAction = def.action('updatedRadioGroupRoot', refresh);
  const retireLocal = (run: ActionContext) => {
    cancelReports(run);
    run.set(mounted, false);
    run.set(active, false);
    run.set(currentPreferenceId, '');
    run.set(focused, false);
  };
  const unmountedAction = def.action('unmountedRadioGroupRoot', retireLocal);
  const disposeAction = def.action('disposeRadioGroupRoot', retireLocal);

  const focusSelfAction = def.action<[], void>('focusSelf', (run) => {
    if (!run.get(disabled)) roving.focusSelected();
  });

  if (fieldBinding)
    asControlLabel().target(
      def.action<[], void>('radioGroupLabelActivate', (run) => {
        if (run.get(active) && !run.get(disabled)) roving.focusSelected();
      }),
      FIELD_LABEL_PAIR
    );

  def.expose.action(
    '__collectionSetCurrent',
    def.action<[string], void>('setRadioCurrent', (run, id) => {
      if (!run.get(mounted)) return;
      publish(run, id);
      sampleFocus(run);
    })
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
  def.expose.action('__collectionRefresh', def.action('refreshRadioGroup', refresh));
  def.expose.action(
    'getCollectionCount',
    def.action(
      'getCollectionCount',
      (run) =>
        run.anatomy.order.partsOf(RADIO_GROUP_FAMILY, 'item').where('__collectionActive', true)
          .length
    )
  );
  def.expose.action(
    '__collectionItemAt',
    def.action<[number], CollectionItem>('collectionItemAt', (run, index) => {
      const items = run.anatomy.order
        .partsOf(RADIO_GROUP_FAMILY, 'item')
        .where('__collectionActive', true);
      const part = items.at(index);
      return {
        instanceId: part.id(),
        value: part.get('__collectionValue'),
        disabled: part.get('__collectionDisabled'),
        index,
        total: items.length,
        first: index === 0,
        last: index === items.length - 1,
      };
    })
  );
  def.expose.value(
    'getCollectionItems',
    function (this: {
      getCollectionCount(): number;
      __collectionItemAt(index: number): CollectionItem;
    }) {
      const total = this.getCollectionCount();
      let result: CollectionItem[] = [];
      for (let i = 0; i < total; i += 1) result = [...result, this.__collectionItemAt(i)];
      return result;
    }
  );

  def.lifecycle.onCreated(initAction);
  def.lifecycle.onMounted(mountedAction);
  def.lifecycle.onUpdated(updatedAction);
  def.lifecycle.onUnmounted(unmountedAction);
  def.lifecycle.onBeforeDispose(disposeAction);

  def.anatomy.subscribeParts(RADIO_GROUP_FAMILY, 'item', updatedAction);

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
  setup() {
    return asRadioGroupRoot().render;
  },
});

export default radioGroupRoot;
