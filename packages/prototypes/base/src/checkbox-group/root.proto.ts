import {
  asAccessible,
  asControlLabel,
  defineAsHook,
  definePrototype,
  delay,
  equals,
  list,
  type ActionContext,
  type TemplateNode,
  type Definition,
  type Renderer,
  type StateHandle,
} from '@proto.ui/core/authoring';
import { asOptionalFieldControl } from '../field/control-binding.proto';
import { FIELD_LABEL_PAIR } from '../field/shared';
import { CHECKBOX_GROUP_CONTEXT, CHECKBOX_GROUP_FAMILY, normalizeSelection } from './shared';
import type {
  CheckboxGroupRootProps,
  CheckboxGroupRootExposes,
  CheckboxGroupRootAsHookContract,
} from './types';

type ItemFacts = { value: string; disabled: boolean };

type CheckboxGroupRootResult = {
  checked: StateHandle<boolean>;
  indeterminate: StateHandle<boolean>;
  disabled: StateHandle<boolean>;
  readOnly: StateHandle<boolean>;
  label: StateHandle<string>;
  render: (renderer: Renderer) => TemplateNode | null;
};

function setupCheckboxGroupRoot(def: Definition) {
  const binding = asOptionalFieldControl() as unknown as {
    state: {
      fieldDisabled: StateHandle<boolean>;
      fieldReadOnly: StateHandle<boolean>;
    };
    authoringState?: {
      fieldDisabled: StateHandle<boolean>;
      fieldReadOnly: StateHandle<boolean>;
    };
    report: (
      report: {
        value: string[];
        initialValue?: string[];
        focused?: boolean;
        reason?: 'sync' | 'input' | 'change' | 'blur' | 'compositionend';
      },
      run?: ActionContext
    ) => boolean;
    setPolicy: (
      policy: { disabled?: boolean; readOnly?: boolean; required?: boolean },
      run?: ActionContext
    ) => boolean;
  };
  const bindingState = binding.authoringState ?? binding.state;
  def.anatomy.claim(CHECKBOX_GROUP_FAMILY, { role: 'root' });
  const props = def.props.define({
    value: { type: 'string-list', optional: true },
    defaultValue: { type: 'string-list', default: [] },
    ariaLabel: { type: 'string', default: '', empty: 'fallback' },
  });
  const checked = def.state.define<boolean>('checked', { initialize: () => false });
  const indeterminate = def.state.define<boolean>('indeterminate', { initialize: () => false });
  const disabled = def.state.define<boolean>('disabled', { initialize: () => false });
  const readOnly = def.state.define<boolean>('readOnly', { initialize: () => false });
  const label = def.state.define<string>('label', { initialize: () => '' });
  const groupValue = def.state.define<string[]>('groupValue', { initialize: () => [] });
  def.expose.state('checked', checked);
  def.expose.state('indeterminate', indeterminate);
  def.expose.state('disabled', disabled);
  def.expose.state('readOnly', readOnly);
  const valueChangeEvent = def.expose.event<{ value: string[] }>('valueChange');
  const emitSignal = def.state.define<number>('emitSignal', { initialize: () => 0 });
  let pendingEmit: { value: string[]; view: number; baseline?: string[] } | undefined;
  const emitChange = def.action('emitCheckboxGroupValueChange', (run) => {
    const pending = pendingEmit;
    pendingEmit = undefined;
    if (typeof pending === 'undefined' || !active || pending.view !== viewEpoch) return;
    run.emit(valueChangeEvent, { value: [...pending.value] });
    if (typeof pending.baseline !== 'undefined') scheduleChangeReport(run, pending.baseline);
  });
  def.observe(emitSignal, emitChange);
  const stageChangeEmit = (run: ActionContext, next: string[], baseline?: string[]) => {
    pendingEmit = { value: [...next], view: viewEpoch, baseline };
    run.set(emitSignal, run.get(emitSignal) + 1);
  };

  const a11y = asAccessible();
  a11y.role('group');
  a11y.name(label);

  def.context.provide(
    CHECKBOX_GROUP_CONTEXT,
    (
      read
    ): {
      value: string[];
      disabled: boolean;
      readOnly: boolean;
      checked: boolean;
      indeterminate: boolean;
    } => ({
      value: read.get(groupValue) as unknown as string[],
      disabled: read.get(disabled),
      readOnly: read.get(readOnly),
      checked: read.get(checked),
      indeterminate: read.get(indeterminate),
    })
  );

  let active = false;
  let mounted = false;
  let value: string[] = [];
  let initialValue: string[] = [];
  let previousFocused = false;
  let viewEpoch = 0;
  let changeEpoch = 0;
  let pendingBefore: string[] | undefined;
  let focusTaskEpoch = 0;

  let itemFacts = new Map<string, ItemFacts>();

  const readItems = (run: ActionContext): ItemFacts[] => {
    try {
      const parts = run.anatomy.order.partsOf(CHECKBOX_GROUP_FAMILY, 'item');
      let result: ItemFacts[] = [];
      for (let i = 0; i < parts.length; i += 1) {
        const part = parts.at(i);
        const id = part.id();
        const known = itemFacts.get(id);
        if (typeof known !== 'undefined') {
          result = [...result, known];
          continue;
        }
        const read = part.getExpose('__groupItem');
        if (typeof read !== 'function') continue;
        const item = (read as () => Partial<ItemFacts> | null)();
        const itemValue = item?.value;
        const itemDisabled = item?.disabled;
        if (typeof itemValue !== 'string' || typeof itemDisabled !== 'boolean') continue;
        const facts = { value: itemValue, disabled: itemDisabled };
        if (id !== '') itemFacts.set(id, facts);
        result = [...result, facts];
      }
      return result;
    } catch (error) {
      const code = (error as { code?: unknown })?.code;
      if (typeof code === 'string' && code === 'ANATOMY_CLAIM_INVALID') return [];
      throw error;
    }
  };

  const cancelChangeReport = () => {
    changeEpoch++;
    pendingBefore = undefined;
  };

  const changeSignal = def.state.define<number>('changeSignal', { initialize: () => 0 });
  const focusSignal = def.state.define<number>('focusSignal', { initialize: () => 0 });
  let pendingChange: { baseline: string[]; epoch: number; expectedView: number } | undefined;
  let pendingFocusEpoch = 0;

  const processChange = def.action('processCheckboxGroupChangeReport', (run) => {
    const pending = pendingChange;
    pendingChange = undefined;
    if (typeof pending === 'undefined') return;
    if (pending.epoch !== changeEpoch || viewEpoch !== pending.expectedView || !active) return;
    pendingBefore = undefined;
    if (run.get(bindingState.fieldDisabled) || run.get(bindingState.fieldReadOnly)) return;
    if (!equals(value, pending.baseline)) {
      binding.report({ value: [...value], focused: previousFocused, reason: 'change' }, run);
    }
  });
  def.observe(changeSignal, processChange);

  const changeTask = def.task<[string[], number, number], void>(
    'checkboxGroupChangeReport',
    { policy: 'latest', lifetime: 'view' },
    async (task, baseline, epoch, expectedView) => {
      const waited = await task.await(delay, 0);
      if (waited.kind !== 'ok') return;
      pendingChange = { baseline, epoch, expectedView };
      task.set(changeSignal, task.get(changeSignal) + 1);
    }
  );

  const scheduleChangeReport = (run: ActionContext, before: string[]) => {
    const baseline = typeof pendingBefore === 'undefined' ? before : pendingBefore;
    changeEpoch++;
    pendingBefore = baseline;
    const epoch = changeEpoch;
    const expectedView = viewEpoch;
    run.start(changeTask, baseline, epoch, expectedView);
  };

  const publish = (run: ActionContext) => {
    if (!active) return;
    const epoch = viewEpoch;
    const disabledVal = run.get(bindingState.fieldDisabled);
    const readOnlyVal = run.get(bindingState.fieldReadOnly);
    run.set(disabled, disabledVal);
    run.set(readOnly, readOnlyVal);
    if (disabledVal || readOnlyVal) cancelChangeReport();
    const labelVal = run.get(props.ariaLabel);
    run.set(label, labelVal);
    const allItems = readItems(run);
    let enabled = 0;
    let count = 0;
    for (let i = 0; i < allItems.length; i++) {
      const item = allItems[i]!;
      if (item.disabled) continue;
      enabled++;
      if (list.contains(value, item.value)) count++;
    }
    const nextChecked = enabled > 0 && count === enabled;
    const nextIndeterminate = count > 0 && count < enabled;
    run.set(checked, nextChecked);
    run.set(indeterminate, nextIndeterminate);
    run.set(groupValue, [...value]);
    if (viewEpoch !== epoch || !active) return;
    run.context.update(CHECKBOX_GROUP_CONTEXT, {
      value: [...value],
      disabled: disabledVal,
      readOnly: readOnlyVal,
      checked: nextChecked,
      indeterminate: nextIndeterminate,
    });
    if (viewEpoch !== epoch || !active) return;
    binding.report(
      {
        value: [...value],
        initialValue: [...initialValue],
        focused: previousFocused,
        reason: 'sync',
      },
      run
    );
  };

  const request = (run: ActionContext, next: string[]): boolean => {
    if (!active || run.get(disabled) || run.get(readOnly)) return false;
    if (equals(value, next)) return false;
    const before = list.copy(value);
    const epoch = viewEpoch;
    const controlled = run.get(props.value).kind === 'present';
    if (!controlled) value = next;
    publish(run);
    if (viewEpoch !== epoch || !active) return true;
    stageChangeEmit(run, next, before);
    return true;
  };

  const resetValueAction = def.action<[], boolean>('resetValue', (run) => {
    if (!active) return false;
    const epoch = viewEpoch;
    cancelChangeReport();
    if (run.get(props.value).kind === 'omitted') value = [...initialValue];
    publish(run);
    if (viewEpoch !== epoch || !active) return true;
    if (run.get(props.value).kind === 'present') stageChangeEmit(run, initialValue);
    return true;
  });

  const processFocus = def.action('processCheckboxGroupFocusSample', (run) => {
    if (!active || pendingFocusEpoch !== focusTaskEpoch) return;
    const focused = readFocus(run);
    const reason = previousFocused && !focused ? 'blur' : 'sync';
    previousFocused = focused;
    binding.report({ value: [...value], focused, reason }, run);
  });
  def.observe(focusSignal, processFocus);
  const focusTask = def.task<[number], void>(
    'checkboxGroupFocusSample',
    { policy: 'latest', lifetime: 'view' },
    async (task, epoch) => {
      const waited = await task.await(delay, 0);
      if (waited.kind !== 'ok') return;
      pendingFocusEpoch = epoch;
      task.set(focusSignal, task.get(focusSignal) + 1);
    }
  );

  const readFocus = (run: ActionContext): boolean => {
    try {
      const itemParts = run.anatomy.order.partsOf(CHECKBOX_GROUP_FAMILY, 'item');
      const allParts = run.anatomy.order.partsOf(CHECKBOX_GROUP_FAMILY, 'all');
      for (let i = 0; i < itemParts.length + allParts.length; i++) {
        const part = i < itemParts.length ? itemParts.at(i) : allParts.at(i - itemParts.length);
        const read = part.getExpose<{ get?: () => boolean }>('focused');
        if (read?.get?.() ?? false) return true;
      }
      return false;
    } catch (error) {
      const code = (error as { code?: unknown })?.code;
      if (typeof code === 'string' && code === 'ANATOMY_CLAIM_INVALID') return false;
      throw error;
    }
  };

  const scheduleFocus = (run: ActionContext) => {
    focusTaskEpoch++;
    run.start(focusTask, focusTaskEpoch);
  };

  const focusSelfIn = (run: ActionContext) => {
    if (!active || run.get(disabled)) return;
    try {
      const parts = run.anatomy.order.partsOf(CHECKBOX_GROUP_FAMILY, 'item');
      for (let i = 0; i < parts.length; i += 1) {
        const part = parts.at(i);
        const read = part.getExpose('disabled') as { get?: () => boolean } | null | undefined;
        if (read?.get?.() ?? false) continue;
        const focus = part.getExpose('focusSelf');
        if (typeof focus === 'function') (focus as () => void)();
        return;
      }
    } catch (error) {
      const code = (error as { code?: unknown })?.code;
      if (typeof code !== 'string' || code !== 'ANATOMY_CLAIM_INVALID') throw error;
    }
  };

  const focusSelfAction = def.action<[], void>('focusSelf', (run) => focusSelfIn(run));

  asControlLabel().target(
    def.action<[], void>('labelActivate', (run) => {
      focusSelfIn(run);
    }),
    FIELD_LABEL_PAIR
  );

  def.expose.action('resetValue', resetValueAction);
  def.expose.action('focusSelf', focusSelfAction);
  def.expose.action(
    '__focus',
    def.action<[], void>('__focus', (run) => {
      scheduleFocus(run);
    })
  );
  def.expose.action(
    'getValue',
    def.action<[], string[]>('getValue', () => [...value])
  );
  def.expose.action(
    '__itemsChanged',
    def.action<[string?, string?, boolean?], void>('__itemsChanged', (run, id, key, off) => {
      if (typeof id === 'string' && id !== '' && typeof key === 'string' && typeof off === 'boolean')
        itemFacts.set(id, { value: key, disabled: off });
      else itemFacts = new Map<string, ItemFacts>();
      publish(run);
    })
  );
  def.expose.action(
    'requestToggle',
    def.action<[string], boolean>('requestToggle', (run, key) => {
      const items = readItems(run);
      let matched = false;
      for (let i = 0; i < items.length; i++) {
        const item = items[i]!;
        if (item.value !== key) continue;
        if (matched || item.disabled) return false;
        matched = true;
      }
      if (!matched) return false;
      return request(run, list.contains(value, key) ? list.without(value, key) : list.append(value, key));
    })
  );
  def.expose.action(
    'requestAll',
    def.action<[], boolean>('requestAll', (run) => {
      const allItems = readItems(run);
      const keys = allItems.map((item) => item.value);
      if (list.length(list.unique(keys)) !== allItems.length) return false;
      let enabled: string[] = [];
      for (let i = 0; i < allItems.length; i++) {
        const item = allItems[i]!;
        if (!item.disabled) enabled = list.append(enabled, item.value);
      }
      return request(
        run,
        run.get(checked) ? list.withoutAll(value, enabled) : normalizeSelection(list.concat(value, enabled))
      );
    })
  );
  const init = def.action('initCheckboxGroup', (run) => {
    active = true;
    const provided = run.get(props.value);
    value = normalizeSelection(
      provided.kind === 'present' ? provided.value : run.get(props.defaultValue)
    );
    initialValue = [...value];
    publish(run);
  });

  def.lifecycle.onCreated(init);
  def.lifecycle.onMounted(
    def.action('mountedCheckboxGroup', (run) => {
      mounted = true;
      active = true;
      publish(run);
    })
  );
  def.lifecycle.onUpdated(
    def.action('updatedCheckboxGroup', (run) => {
      publish(run);
    })
  );
  const retire = def.action('retireCheckboxGroup', () => {
    active = false;
    mounted = false;
    viewEpoch++;
    itemFacts = new Map<string, ItemFacts>();
    cancelChangeReport();
    focusTaskEpoch++;
    previousFocused = false;
  });
  def.lifecycle.onUnmounted(retire);
  def.lifecycle.onBeforeDispose(retire);

  const syncProps = def.action('syncCheckboxGroupProps', (run) => {
    const provided = run.get(props.value);
    if (provided.kind === 'present') value = normalizeSelection(provided.value);
    publish(run);
  });
  def.observe(
    [props.value, props.ariaLabel, bindingState.fieldDisabled, bindingState.fieldReadOnly],
    syncProps
  );

  def.anatomy.subscribeParts(CHECKBOX_GROUP_FAMILY, 'item', (run, parts) => {
    const retained = new Map<string, ItemFacts>();
    for (let i = 0; i < parts.length; i++) {
      const id = parts.at(i).id();
      const facts = itemFacts.get(id);
      if (typeof facts !== 'undefined') retained.set(id, facts);
    }
    itemFacts = retained;
    publish(run);
    scheduleFocus(run);
  });

  return {
    checked,
    indeterminate,
    disabled,
    readOnly,
    label,
    render: (renderer: Renderer) => renderer.slot(),
  } satisfies CheckboxGroupRootResult;
}

export const asCheckboxGroupRoot = defineAsHook<CheckboxGroupRootResult>({
  name: 'as-checkbox-group-root',
  setup(def) {
    return setupCheckboxGroupRoot(def);
  },
  projectHandle(captured) {
    return {
      stateHandles: captured.stateHandles,
      getState: captured.getState,
      getMethod: captured.getMethod,
      getAsHookHandle: captured.getAsHookHandle,
      render: (renderer: Renderer) => renderer.slot(),
    } as unknown as CheckboxGroupRootResult;
  },
});

const checkboxGroupRoot = definePrototype({
  name: 'base-checkbox-group-root',
  setup(def) {
    const result = setupCheckboxGroupRoot(def);
    return result.render;
  },
});

export default checkboxGroupRoot;
