import {
  asAccessible,
  asControlLabel,
  asFocusable,
  asTrigger,
  defineAsHook,
  definePrototype,
  type ActionContext,
  type AsHook,
  type TemplateNode,
  type Definition,
  type Focusable,
  type FocusRequestOptions,
  type KeyFacts,
  type PressCommitFacts,
  type Renderer,
  type StateHandle,
} from '@proto.ui/core/authoring';
import {
  radioGroupItemId,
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
  render: (renderer: Renderer) => TemplateNode | null;
};

function setupRadioGroupItem(def: Definition) {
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

  const active = def.state.define<boolean>('__authoring_radioItemActive', {
    initialize: () => false,
  });
  const viewEpoch = def.state.define<number>('__authoring_radioItemViewEpoch', {
    initialize: () => 0,
  });

  const focus = asFocusable();
  focus.configure({ disabled });
  focus.roving({ selected: checked, active: rovingActive });

  const group = def.context.consumeOptional(RADIO_GROUP_CONTEXT);
  def.context.provide(RADIO_GROUP_ITEM_CONTEXT, (read) => ({
    checked: read.get(checked),
    disabled: read.get(disabled),
  }));

  const readGroup = (run: ActionContext): RadioGroupContextValue => {
    const consumed = run.get(group);
    return consumed.kind === 'some' ? consumed.value : EMPTY_GROUP;
  };

  const sync = (run: ActionContext, groupValue: RadioGroupContextValue) => {
    const ownDisabled = run.get(props.disabled);
    const effectiveDisabled = groupValue.disabled || ownDisabled;
    const instanceId = radioGroupItemId(run);
    const nextChecked = instanceId !== '' && groupValue.selectedItemId === instanceId;
    const current =
      instanceId !== '' && !effectiveDisabled && groupValue.currentItemId === instanceId;
    run.set(disabled, effectiveDisabled);
    run.set(checked, nextChecked);
    run.set(rovingActive, current);
    if (effectiveDisabled) {
      run.set(hovered, false);
      run.set(pressed, false);
    }
    registerRadioGroupItem(run, {
      instanceId,
      value: run.get(props.value),
      disabled: ownDisabled,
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
      const code = (error as { code?: unknown })?.code;
      if (typeof code === 'string' && code === 'ANATOMY_CLAIM_INVALID') return;
      throw error;
    }
  };

  const syncCollectionAction = def.action('syncRadioItemCollection', (run) => {
    syncCollection(run);
  });

  const setCurrent = (run: ActionContext) => {
    const instanceId = radioGroupItemId(run);
    if (instanceId !== '') setRadioGroupCurrentItem(run, instanceId);
    return instanceId;
  };

  const select = def.expose.event<{ value: string }>('select');

  const requestSelection = (run: ActionContext, epoch = run.get(viewEpoch)): boolean => {
    if (!run.get(active) || run.get(viewEpoch) !== epoch) return false;
    const ownValue = run.get(props.value);
    const accepted = requestRadioGroupValue(run, ownValue);
    if (accepted && run.get(active) && run.get(viewEpoch) === epoch)
      run.emit(select, { value: ownValue });
    return accepted;
  };

  const focusSelfAction = def.action<[FocusRequestOptions?], void>('focusSelf', (run, options) => {
    if (run.get(disabled)) return;
    const epoch = run.get(viewEpoch);
    setCurrent(run);
    if (run.get(active) && run.get(viewEpoch) === epoch) run.focusSelf(options);
  });

  const propsChangedAction = def.action('radioItemPropsChanged', (run) => {
    const currentGroup = readGroup(run);
    sync(run, currentGroup);
    notifyRadioGroupItemsChanged(run, currentGroup.value);
  });

  def.observe(group, syncContextAction);
  def.observe([props.value, props.disabled], propsChangedAction);

  const initAction = def.action('initRadioItem', (run) => {
    run.set(active, true);
    sync(run, readGroup(run));
    syncCollection(run);
  });
  const mountedAction = def.action('mountedRadioItem', (run) => {
    run.set(active, true);
    const currentGroup = readGroup(run);
    sync(run, currentGroup);
    syncCollection(run);
    notifyRadioGroupItemsChanged(run, currentGroup.value);
  });
  const updatedAction = def.action('updatedRadioItem', (run) => {
    run.set(active, true);
    sync(run, readGroup(run));
    syncCollection(run);
  });

  const resetCollection = (run: ActionContext) => {
    run.set(collectionIndex, -1);
    run.set(collectionTotal, 0);
    run.set(collectionFirst, false);
    run.set(collectionLast, false);
  };

  const retireLocal = (run: ActionContext) => {
    run.set(active, false);
    run.set(viewEpoch, run.get(viewEpoch) + 1);
  };

  const unmountedAction = def.action('unmountedRadioItem', (run) => {
    run.set(hovered, false);
    run.set(pressed, false);
    resetCollection(run);
    unregisterRadioGroupItem(run);
    retireLocal(run);
  });
  const disposeAction = def.action('disposeRadioItem', (run) => {
    unregisterRadioGroupItem(run);
    retireLocal(run);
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
    const instanceId = setCurrent(run);
    if (
      (typeof currentGroup.readOnly === 'boolean' && currentGroup.readOnly) ||
      currentGroup.currentItemId === instanceId
    )
      return;
    requestSelection(run);
  });
  def.observe(focus.focused, onFocus);

  const activateAction = def.action<[], void>('activate', (run) => {
    if (!run.get(active) || run.get(disabled)) return;
    const epoch = run.get(viewEpoch);
    setCurrent(run);
    if (!run.get(active) || run.get(viewEpoch) !== epoch || run.get(disabled)) return;
    requestSelection(run);
  });

  const labelActivateAction = def.action<[], void>('radioItemLabelActivate', (run) => {
    if (!run.get(active) || run.get(disabled)) return;
    const epoch = run.get(viewEpoch);
    run.set(pressed, false);
    setCurrent(run);
    if (!run.get(active) || run.get(viewEpoch) !== epoch || run.get(disabled)) return;
    run.focusSelf({ reason: 'pointer' });
    requestSelection(run, epoch);
  });

  const pressCommitAction = def.action<[PressCommitFacts], void>('pressCommit', (run, facts) => {
    if (!run.get(active)) return;
    const epoch = run.get(viewEpoch);
    run.set(pressed, false);
    if (run.get(disabled) || facts?.key === 'Enter') return;
    setCurrent(run);
    if (!run.get(active) || run.get(viewEpoch) !== epoch || run.get(disabled)) return;
    requestSelection(run);
  });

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
      if (!run.get(active) || run.get(disabled)) return;
      const epoch = run.get(viewEpoch);
      run.set(pressed, true);
      if (!run.get(active) || run.get(viewEpoch) !== epoch) return;
      setCurrent(run);
      if (run.get(active) && run.get(viewEpoch) === epoch) run.focusSelf({ reason: 'pointer' });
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
    setup: setupRadioGroupItem,
  });

const radioGroupItem = definePrototype({
  name: 'base-radio-group-item',
  setup(def) {
    const result = setupRadioGroupItem(def);
    return result.render;
  },
});

export default radioGroupItem;
