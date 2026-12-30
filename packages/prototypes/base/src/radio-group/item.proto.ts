import {
  asAccessible,
  asControlLabel,
  asFocusable,
  asTrigger,
  defineAsHook,
  definePrototype,
  type ActionContext,
  type AsHook,
  type AuthoringTemplateNode,
  type Definition,
  type Focusable,
  type FocusRequestOptions,
  type KeyFacts,
  type PressCommitFacts,
  type Renderer,
  type StateHandle,
} from '@proto.ui/core/authoring';
import { ensureRadioGroupContextSubscription } from './context-compat';
import {
  createRadioGroupItemId,
  notifyRadioGroupFocus,
  notifyRadioGroupItemsChanged,
  RADIO_GROUP_CONTEXT,
  RADIO_GROUP_FAMILY,
  RADIO_GROUP_ITEM_CONTEXT,
  registerRadioGroupItem,
  requestRadioGroupValue,
  setRadioGroupCurrentItem,
  unregisterRadioGroupItem,
  type RadioGroupContextValue,
} from './shared';

const EMPTY_GROUP: RadioGroupContextValue = {
  value: '',
  controlled: false,
  disabled: false,
  readOnly: false,
  selectedItemId: '',
  currentItemId: '',
};

export type RadioGroupItemHookResult = {
  checked: StateHandle<boolean>;
  disabled: StateHandle<boolean>;
  hovered: StateHandle<boolean>;
  pressed: StateHandle<boolean>;
  focused: Focusable['focused'];
  focusVisible: Focusable['focusVisible'];
  render: (renderer: Renderer) => AuthoringTemplateNode | null;
};

function setupRadioGroupItem(def: Definition) {
  ensureRadioGroupContextSubscription();
  def.anatomy.claim(RADIO_GROUP_FAMILY, { role: 'item' });
  asTrigger();
  const props = def.props.define({
    value: { type: 'string', default: '', empty: 'fallback' },
    disabled: { type: 'boolean', default: false, empty: 'fallback' },
  });
  const checked = def.state.define<boolean>('checked', { initialize: () => false });
  const disabled = def.state.define<boolean>('disabled', { initialize: () => false });
  const hovered = def.state.define<boolean>('hovered', { initialize: () => false });
  const pressed = def.state.define<boolean>('pressed', { initialize: () => false });
  const rovingActive = def.state.define<boolean>('rovingActive', { initialize: () => false });
  const collectionIndex = def.state.define<number>('collectionIndex', { initialize: () => -1 });
  const collectionTotal = def.state.define<number>('collectionTotal', { initialize: () => 0 });
  const collectionFirst = def.state.define<boolean>('collectionFirst', { initialize: () => false });
  const collectionLast = def.state.define<boolean>('collectionLast', { initialize: () => false });

  const instanceId = createRadioGroupItemId();
  let itemValue = '';
  let itemDisabled = false;
  let active = false;
  let viewEpoch = 0;

  const focus = asFocusable();
  focus.configure({ disabled });
  focus.roving({ selected: checked, active: rovingActive });

  const group = def.context.consumeOptional(RADIO_GROUP_CONTEXT);
  def.context.provide(RADIO_GROUP_ITEM_CONTEXT, (read) => ({
    checked: read.get(checked),
    disabled: read.get(disabled),
  }));

  const readGroup = (run: ActionContext): RadioGroupContextValue => {
    const consumed = run.get(group) as { kind: 'some' | 'none'; value?: RadioGroupContextValue };
    return consumed.kind === 'some' && consumed.value ? consumed.value : EMPTY_GROUP;
  };

  const sync = (run: ActionContext, groupValue: RadioGroupContextValue) => {
    const ownDisabled = run.get(props.disabled) === true;
    const effectiveDisabled = groupValue.disabled || ownDisabled;
    const nextChecked = groupValue.selectedItemId === instanceId;
    const current = !effectiveDisabled && groupValue.currentItemId === instanceId;
    itemValue = (run.get(props.value) as string | undefined) ?? '';
    itemDisabled = ownDisabled;
    run.set(disabled, effectiveDisabled);
    run.set(checked, nextChecked);
    run.set(rovingActive, current);
    if (effectiveDisabled) {
      run.set(hovered, false);
      run.set(pressed, false);
    }
    registerRadioGroupItem(run, {
      instanceId,
      value: itemValue,
      disabled: itemDisabled,
    });
  };

  const syncContextAction = def.action('syncRadioItemContext', (run) => {
    sync(run, readGroup(run));
  });

  const syncCollection = (run: ActionContext) => {
    try {
      const parts = run.anatomy.order.partsOf(RADIO_GROUP_FAMILY, 'item');
      const selfId = run.anatomy.order.idOfSelf(RADIO_GROUP_FAMILY);
      let index = -1;
      for (let i = 0; i < parts.length; i += 1) {
        if (parts.at(i).id() === selfId) {
          index = i;
          break;
        }
      }
      const total = parts.length;
      if (index < 0 || total <= 0) {
        run.set(collectionIndex, -1);
        run.set(collectionTotal, 0);
        run.set(collectionFirst, false);
        run.set(collectionLast, false);
        return;
      }
      run.set(collectionIndex, index);
      run.set(collectionTotal, total);
      run.set(collectionFirst, index === 0);
      run.set(collectionLast, index === total - 1);
    } catch (error) {
      if ((error as { code?: string }).code === 'ANATOMY_CLAIM_INVALID') return;
      throw error;
    }
  };

  const syncCollectionAction = def.action('syncRadioItemCollection', (run) => {
    syncCollection(run);
  });

  const setCurrent = (run: ActionContext) => {
    setRadioGroupCurrentItem(run, instanceId);
  };

  const select = def.expose.event<{ value: string }>('select');

  const requestSelection = (run: ActionContext, isCurrent?: () => boolean): boolean => {
    if (!active) return false;
    const epoch = viewEpoch;
    const ownValue = (run.get(props.value) as string | undefined) ?? '';
    const accepted = requestRadioGroupValue(run, ownValue);
    if (accepted && active && viewEpoch === epoch && (!isCurrent || isCurrent()))
      run.emit(select, { value: ownValue });
    return accepted;
  };

  const focusSelfAction = def.action<[FocusRequestOptions?], void>('focusSelf', (run, options) => {
    if (run.get(disabled)) return;
    const epoch = viewEpoch;
    setCurrent(run);
    if (active && viewEpoch === epoch) run.focusSelf(options);
  });

  const propsChangedAction = def.action('radioItemPropsChanged', (run) => {
    const currentGroup = readGroup(run);
    sync(run, currentGroup);
    notifyRadioGroupItemsChanged(run, currentGroup.value);
  });

  def.observe(group, syncContextAction);
  def.observe([props.value, props.disabled], propsChangedAction);

  const initAction = def.action('initRadioItem', (run) => {
    active = true;
    sync(run, readGroup(run));
    syncCollection(run);
  });
  const mountedAction = def.action('mountedRadioItem', (run) => {
    active = true;
    const currentGroup = readGroup(run);
    sync(run, currentGroup);
    syncCollection(run);
    notifyRadioGroupItemsChanged(run, currentGroup.value);
  });
  const updatedAction = def.action('updatedRadioItem', (run) => {
    active = true;
    sync(run, readGroup(run));
    syncCollection(run);
  });

  const resetCollection = (run: ActionContext) => {
    run.set(collectionIndex, -1);
    run.set(collectionTotal, 0);
    run.set(collectionFirst, false);
    run.set(collectionLast, false);
  };

  const retireLocal = () => {
    active = false;
    viewEpoch++;
  };

  const unmountedAction = def.action('unmountedRadioItem', (run) => {
    run.set(hovered, false);
    run.set(pressed, false);
    resetCollection(run);
    unregisterRadioGroupItem(run);
    retireLocal();
  });
  const disposeAction = def.action('disposeRadioItem', (run) => {
    unregisterRadioGroupItem(run);
    retireLocal();
  });

  def.lifecycle.onCreated(initAction);
  def.lifecycle.onMounted(mountedAction);
  def.lifecycle.onUpdated(updatedAction);
  def.lifecycle.onUnmounted(unmountedAction);
  def.lifecycle.onBeforeDispose(disposeAction);

  def.anatomy.subscribeParts(RADIO_GROUP_FAMILY, 'item', syncCollectionAction);

  const onFocus = def.action('radioItemFocus', (run) => {
    const currentGroup = readGroup(run);
    notifyRadioGroupFocus(run, currentGroup.value);
    if (!run.get(focus.focused) || run.get(disabled)) return;
    setCurrent(run);
    if (currentGroup.readOnly || currentGroup.currentItemId === instanceId) return;
    requestSelection(run);
  });
  def.observe(focus.focused, onFocus);

  const activateAction = def.action<[], void>('activate', (run) => {
    if (!active || run.get(disabled)) return;
    const epoch = viewEpoch;
    setCurrent(run);
    if (!active || viewEpoch !== epoch || run.get(disabled)) return;
    requestSelection(run, () => active && viewEpoch === epoch);
  });

  const labelActivateAction = def.action<[], void>('radioItemLabelActivate', (run) => {
    if (!active || run.get(disabled)) return;
    const epoch = viewEpoch;
    run.set(pressed, false);
    setCurrent(run);
    if (!active || viewEpoch !== epoch || run.get(disabled)) return;
    run.focusSelf({ reason: 'pointer' });
    requestSelection(run, () => active && viewEpoch === epoch);
  });

  const pressCommitAction = def.action<[PressCommitFacts], void>(
    'pressCommit',
    (run, facts) => {
      if (!active) return;
      const epoch = viewEpoch;
      run.set(pressed, false);
      if (run.get(disabled) || facts?.key === 'Enter') return;
      setCurrent(run);
      if (!active || viewEpoch !== epoch || run.get(disabled)) return;
      requestSelection(run, () => active && viewEpoch === epoch);
    }
  );

  const accessible = asAccessible();
  accessible.role('radio');
  accessible.nameFromContent();
  accessible.state('checked', checked);
  accessible.state('disabled', disabled);
  accessible.action('activate', activateAction);
  asControlLabel().target(labelActivateAction);

  def.event.onGlobal(
    'key.down',
    def.action<[KeyFacts], void>('radioItemKeyDown', () => {}),
    {
      preventDefault: (read, event) =>
        !read.get(disabled) && read.get(focus.focused) && event.key === ' ',
    }
  );
  def.event.on('press.commit', pressCommitAction);

  def.event.on(
    'pointer.enter',
    def.action('radioItemPointerEnter', (run) => {
      if (!run.get(disabled)) run.set(hovered, true);
    })
  );
  const clearTransient = def.action('radioItemClearTransient', (run) => {
    run.set(hovered, false);
    run.set(pressed, false);
  });
  def.event.on('pointer.leave', clearTransient);
  def.event.on('press.cancel', clearTransient);
  def.event.on(
    'pointer.cancel',
    def.action('radioItemPointerCancel', (run) => {
      run.set(hovered, false);
      run.set(pressed, false);
      const currentGroup = readGroup(run);
      setRadioGroupCurrentItem(run, currentGroup.selectedItemId);
    })
  );
  def.event.on(
    'pointer.down',
    def.action('radioItemPointerDown', (run) => {
      if (!active || run.get(disabled)) return;
      const epoch = viewEpoch;
      run.set(pressed, true);
      if (!active || viewEpoch !== epoch) return;
      setCurrent(run);
      if (active && viewEpoch === epoch) run.focusSelf({ reason: 'pointer' });
    })
  );
  def.event.on(
    'pointer.up',
    def.action('radioItemPointerUp', (run) => {
      run.set(pressed, false);
    })
  );

  def.expose.state('checked', checked);
  def.expose.state('disabled', disabled);
  def.expose.state('hovered', hovered);
  def.expose.state('focused', focus.focused);
  def.expose.state('focusVisible', focus.focusVisible);
  def.expose.state('pressed', pressed);
  def.expose.state('collectionIndex', collectionIndex);
  def.expose.state('collectionTotal', collectionTotal);
  def.expose.state('collectionFirst', collectionFirst);
  def.expose.state('collectionLast', collectionLast);
  def.expose.action('focusSelf', focusSelfAction);

  return {
    checked,
    disabled,
    hovered,
    pressed,
    focused: focus.focused,
    focusVisible: focus.focusVisible,
    render: (renderer: Renderer) => renderer.slot(),
  };
}

export const asRadioGroupItem: AsHook<RadioGroupItemHookResult> =
  defineAsHook<RadioGroupItemHookResult>({
    name: 'as-radio-group-item',
    setup: (def) => setupRadioGroupItem(def),
    projectHandle(captured) {
      return {
        stateHandles: captured.stateHandles,
        getState: captured.getState,
        getMethod: captured.getMethod,
        getAsHookHandle: captured.getAsHookHandle,
        render: (renderer: Renderer) => renderer.slot(),
      } as unknown as RadioGroupItemHookResult;
    },
  });

const radioGroupItem = definePrototype({
  name: 'base-radio-group-item',
  setup(def) {
    const result = setupRadioGroupItem(def);
    return result.render;
  },
});

export default radioGroupItem;
