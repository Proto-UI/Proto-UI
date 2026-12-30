import {
  asAccessible,
  asFocusable,
  asTrigger,
  defineAsHook,
  definePrototype,
  text,
  type ActionContext,
  type AsHook,
  type Definition,
  type KeyFacts,
  type PartRequestResult,
  type PointerFacts,
  type PressCommitFacts,
  type StateHandle,
} from '@proto.ui/core/authoring';
import { requestSelectOpen, SELECT_CONTEXT, SELECT_FAMILY, type SelectFocusReason } from './shared';

type CollectionItemRecord = {
  value: string;
  textValue: string;
  disabled: boolean;
  index: number;
  total: number;
  first: boolean;
  last: boolean;
};

type CollectionMetaRecord = {
  value: string;
  textValue: string;
  disabled: boolean;
};

function setupSelectItem(def: Definition) {
  def.anatomy.claim(SELECT_FAMILY, { role: 'item' });

  const props = def.props.define({
    disabled: { type: 'boolean', default: false, empty: 'fallback' },
    value: { type: 'string', default: '', empty: 'fallback' },
    textValue: { type: 'string', default: '', empty: 'fallback' },
    closeOnSelect: { type: 'boolean', optional: true, empty: 'fallback' },
  });
  const context = def.context.consumeOptional(SELECT_CONTEXT);

  const disabled = def.state.define<boolean>('disabled', { initialize: () => false });
  const hovered = def.state.define<boolean>('hovered', { initialize: () => false });
  const pressed = def.state.define<boolean>('pressed', { initialize: () => false });
  const focused = def.state.define<boolean>('focused', { initialize: () => false });
  const focusVisible = def.state.define<boolean>('focusVisible', { initialize: () => false });
  const active = def.state.define<boolean>('active', { initialize: () => false });
  const selected = def.state.define<boolean>('selected', { initialize: () => false });
  const liveValue = def.state.define<string>('liveValue', {
    initialize: (read) => read.get(props.value),
  });
  const liveTextValue = def.state.define<string>('liveTextValue', {
    initialize: (read) => {
      const raw = read.get(props.textValue);
      return raw === '' ? read.get(props.value) : raw;
    },
  });
  const liveDisabled = def.state.define<boolean>('liveDisabled', {
    initialize: (read) => read.get(props.disabled),
  });
  const effectiveValue = def.state.define<string>('effectiveValue', {
    initialize: (read) => read.get(props.value),
  });
  const effectiveTextValue = def.state.define<string>('effectiveTextValue', {
    initialize: (read) => {
      const raw = read.get(props.textValue);
      return raw === '' ? read.get(props.value) : raw;
    },
  });
  const effectiveDisabled = def.state.define<boolean>('effectiveDisabled', {
    initialize: (read) => read.get(props.disabled),
  });
  const textCount = def.state.define<number>('textCount', { initialize: () => 0 });
  const snapshotEntry = def.state.define<string>('snapshotEntry', { initialize: () => '' });
  const alignmentEntry = def.state.define<string>('alignmentEntry', { initialize: () => '' });
  const collectionIndex = def.state.define<number>('collectionIndex', { initialize: () => -1 });
  const collectionTotal = def.state.define<number>('collectionTotal', { initialize: () => 0 });
  const collectionFirst = def.state.define<boolean>('collectionFirst', { initialize: () => false });
  const collectionLast = def.state.define<boolean>('collectionLast', { initialize: () => false });
  const commitReason = def.state.define<string>('commitReason', {
    initialize: () => 'programmatic',
  });
  const viewActive = def.state.define<boolean>('viewActive', { initialize: () => false });

  asTrigger();
  const focus = asFocusable();
  focus.configure({ disabled });
  focus.roving({ selected, active });

  const accessible = asAccessible();
  accessible.role('option');
  accessible.nameFromContent();
  accessible.state('selected', selected);
  accessible.state('disabled', disabled);
  const selectEvent = def.expose.event<{ value: string; reason: string }>('select');

  const encodeText = (valueText: string): string =>
    text.fromNumber(text.utf16Length(valueText)) + ':' + valueText;
  const encodeEntry = (valueText: string, textOut: string, isDisabled: boolean): string =>
    encodeText(valueText) + encodeText(textOut) + (isDisabled ? '1' : '0');

  const notifyRootRefresh = (run: ActionContext): void => {
    const roots = run.anatomy.order.partsOf(SELECT_FAMILY, 'root');
    if (roots.length === 0) return;
    roots.at(0).call('__refreshSelectedText');
  };
  const syncSnapshotEntry = (run: ActionContext): void => {
    const valueNow = run.get(liveValue);
    const rawText = run.get(liveTextValue);
    const textNow = rawText === '' ? valueNow : rawText;
    const disabledNow = run.get(liveDisabled) || run.get(disabled);
    run.set(effectiveValue, valueNow);
    run.set(effectiveTextValue, textNow);
    run.set(effectiveDisabled, disabledNow);
    run.set(
      snapshotEntry,
      encodeEntry(valueNow, textNow, disabledNow) + text.fromNumber(run.get(textCount))
    );
    run.set(alignmentEntry, encodeEntry(valueNow, textNow, run.get(liveDisabled)));
  };
  const updateActiveValue = (run: ActionContext, withFocusHandoff: boolean = false): void => {
    if (run.get(disabled)) return;
    const ownValue = run.get(props.value);
    if (ownValue === '') return;
    run.set(active, true);
    const roots = run.anatomy.order.partsOf(SELECT_FAMILY, 'root');
    if (roots.length === 0) return;
    roots.at(0).call('__setActiveValue', ownValue, withFocusHandoff);
  };
  const clearTransientActive = (run: ActionContext): void => {
    run.set(active, false);
    const consumed = run.get(context);
    if (consumed.kind === 'none') return;
    if (consumed.value.open === false) return;
    const ownValue = run.get(props.value);
    if (ownValue === '') return;
    if (consumed.value.activeValue !== ownValue) return;
    const roots = run.anatomy.order.partsOf(SELECT_FAMILY, 'root');
    if (roots.length === 0) return;
    roots.at(0).call('__clearActiveValue', ownValue);
  };
  const syncItem = (run: ActionContext): void => {
    const ownValue = run.get(props.value);
    const consumed = run.get(context);
    const ctxDisabled = consumed.kind === 'some' ? consumed.value.disabled : false;
    const ctxOpen = consumed.kind === 'some' ? consumed.value.open : false;
    const ctxPendingOpen = consumed.kind === 'some' ? consumed.value.pendingOpen : false;
    const ctxValue = consumed.kind === 'some' ? consumed.value.value : '';
    const ctxActiveValue = consumed.kind === 'some' ? consumed.value.activeValue : '';
    const nextDisabled = run.get(props.disabled) || ctxDisabled;
    run.set(disabled, nextDisabled);
    if (consumed.kind === 'none') {
      run.set(hovered, false);
      run.set(pressed, false);
    } else if (ctxOpen === false && ctxPendingOpen === false) {
      run.set(hovered, false);
      run.set(pressed, false);
    }
    const nextSelected = ownValue !== '' && ownValue === ctxValue;
    const focusedNow = run.get(focus.focused);
    const ownActive = ownValue !== '' && ownValue === ctxActiveValue;
    const nextActive =
      consumed.kind === 'some' && ctxOpen && nextDisabled === false && (focusedNow || ownActive);
    run.set(selected, nextSelected);
    run.set(active, nextActive);
    syncSnapshotEntry(run);
  };
  const updateCollectionPosition = (run: ActionContext): void => {
    if (run.get(context).kind === 'none' || !run.get(viewActive)) return;
    const items = run.anatomy.order.partsOf(SELECT_FAMILY, 'item');
    const selfId = run.anatomy.order.idOfSelf(SELECT_FAMILY);
    const index = selfId === '' ? -1 : items.indexOfId(selfId);
    const total = items.length;
    run.set(collectionIndex, index);
    run.set(collectionTotal, total);
    run.set(collectionFirst, index === 0 && total > 0);
    run.set(collectionLast, index >= 0 && index === total - 1);
  };

  const syncContext = def.action('itemSyncContext', (run) => syncItem(run));
  def.observe(context, syncContext);

  const itemPropsChanged = def.action('itemPropsChanged', (run) => {
    const ownValue = run.get(props.value);
    const rawText = run.get(props.textValue);
    run.set(liveValue, ownValue);
    run.set(liveTextValue, rawText === '' ? ownValue : rawText);
    run.set(liveDisabled, run.get(props.disabled));
    if (run.get(viewActive) === false) {
      syncSnapshotEntry(run);
      return;
    }
    const consumed = run.get(context);
    run.set(
      disabled,
      run.get(props.disabled) || (consumed.kind === 'some' && consumed.value.disabled)
    );
    syncSnapshotEntry(run);
  });
  // 旧包装层也须先发布这一行的新事实，Root 才能读取整个集合。
  def.observe(
    snapshotEntry,
    def.action('publishItemSnapshot', (run) => {
      if (run.get(viewActive) && run.get(context).kind === 'some') notifyRootRefresh(run);
    })
  );
  def.observe([props.value, props.textValue, props.disabled], itemPropsChanged);

  const syncFocus = def.action('itemSyncFocus', (run) => {
    const nextFocused = run.get(focus.focused);
    const nextVisible = run.get(focus.focusVisible);
    run.set(focused, nextFocused);
    run.set(focusVisible, nextVisible);
    if (nextFocused) {
      updateActiveValue(run, true);
      return;
    }
    if (run.get(hovered) === false) {
      clearTransientActive(run);
      return;
    }
    syncItem(run);
  });
  def.observe([focus.focused, focus.focusVisible], syncFocus);

  const getCollectionItem = def.action<[], CollectionItemRecord>('getCollectionItem', (run) => {
    const ownValue = run.get(props.value);
    const rawText = run.get(props.textValue);
    return {
      value: ownValue,
      textValue: rawText === '' ? ownValue : rawText,
      disabled: run.get(props.disabled),
      index: run.get(collectionIndex),
      total: run.get(collectionTotal),
      first: run.get(collectionFirst),
      last: run.get(collectionLast),
    };
  });
  const readCollectionMeta = def.action<[], CollectionMetaRecord>('__collectionItem', (run) => {
    const ownValue = run.get(props.value);
    const rawText = run.get(props.textValue);
    return {
      value: ownValue,
      textValue: rawText === '' ? ownValue : rawText,
      disabled: run.get(props.disabled),
    };
  });

  const clearTransient = def.action('itemClearTransient', (run) => {
    run.set(hovered, false);
    run.set(pressed, false);
  });
  def.event.on(
    'pointer.enter',
    def.action('itemPointerEnter', (run) => {
      if (run.get(disabled) === false) run.set(hovered, true);
    })
  );
  def.event.on(
    'pointer.leave',
    def.action('itemPointerLeave', (run) => {
      run.set(hovered, false);
      run.set(pressed, false);
      if (run.get(focus.focused) === false) clearTransientActive(run);
    })
  );
  def.event.on('pointer.cancel', clearTransient);
  def.event.on('press.cancel', clearTransient);
  def.event.on(
    'pointer.down',
    def.action('itemPointerDown', (run) => {
      if (run.get(disabled) === false) run.set(pressed, true);
    })
  );
  def.event.on(
    'pointer.up',
    def.action('itemPointerUp', (run) => {
      run.set(pressed, false);
    })
  );
  def.event.on(
    'pointer.move',
    def.action<[PointerFacts], void>('itemPointerMove', (run, facts) => {
      if (facts.pointerType !== 'mouse') return;
      if (facts.pointerButtons !== 'none') return;
      if (run.get(props.disabled) || run.get(disabled)) return;
      const selfId = run.anatomy.order.idOfSelf(SELECT_FAMILY);
      if (selfId === '') return;
      const roots = run.anatomy.order.partsOf(SELECT_FAMILY, 'root');
      if (roots.length === 0) return;
      roots.at(0).call('__pointerMove', selfId);
    })
  );

  def.event.on(
    'key.down',
    def.action<[KeyFacts], void>('itemKeyDown', (run, facts) => {
      if (facts.key !== 'Tab') return;
      if (run.get(disabled) || run.get(focus.focused) === false) return;
      const consumed = run.get(context);
      if (consumed.kind === 'none') return;
      if (consumed.value.open === false) return;
      requestSelectOpen(run, false, 'tab', 'keyboard', '');
    })
  );

  const onCommitResult = def.action<[PartRequestResult<boolean>], void>(
    'itemCommitResult',
    (run, result) => {
      if (run.get(viewActive) === false) return;
      if (result.kind !== 'ok') return;
      if (result.value !== true) return;
      const ownValue = run.get(props.value);
      const rawReason = run.get(commitReason);
      const reason: SelectFocusReason =
        rawReason === 'keyboard'
          ? 'keyboard'
          : rawReason === 'pointer'
            ? 'pointer'
            : 'programmatic';
      const latest = run.get(context);
      if (latest.kind === 'some') {
        if (latest.value.open) updateActiveValue(run);
      }
      run.emit(selectEvent, { value: ownValue, reason });
      if (run.get(viewActive) === false) return;
      const closeOn = run.get(props.closeOnSelect);
      const ctxClose = latest.kind === 'some' ? latest.value.closeOnSelect : true;
      const closeOnSelect = closeOn.kind === 'present' ? closeOn.value : ctxClose;
      if (closeOnSelect === false) return;
      const roots = run.anatomy.order.partsOf(SELECT_FAMILY, 'root');
      if (roots.length === 0) return;
      roots.at(0).call('__requestOpen', false, 'item.select', reason, '');
    }
  );

  const commitItem = (run: ActionContext, reason: SelectFocusReason): void => {
    run.set(commitReason, reason);
    const ownValue = run.get(props.value);
    const roots = run.anatomy.order.partsOf(SELECT_FAMILY, 'root');
    if (roots.length === 0) return;
    roots.at(0).call('__setCommitReason', reason);
    roots.at(0).request('commit', onCommitResult, ownValue);
  };

  const pressCommit = def.action<[PressCommitFacts], void>('itemPressCommit', (run, facts) => {
    run.set(pressed, false);
    if (run.get(disabled) || run.get(props.disabled)) return;
    const consumed = run.get(context);
    if (consumed.kind === 'none') return;
    if (consumed.value.readOnly) return;
    const reason: SelectFocusReason = facts.key === '' ? 'pointer' : 'keyboard';
    commitItem(run, reason);
  });
  def.event.on('press.commit', pressCommit);

  const activate = def.action('activate', (run) => {
    if (run.get(disabled) || run.get(props.disabled)) return;
    const consumed = run.get(context);
    if (consumed.kind === 'none') return;
    if (consumed.value.readOnly) return;
    commitItem(run, 'programmatic');
  });
  accessible.action('activate', activate);

  def.lifecycle.onCreated(
    def.action('itemCreated', (run) => {
      run.set(viewActive, true);
      syncItem(run);
    })
  );
  def.lifecycle.onMounted(
    def.action('itemMounted', (run) => {
      run.set(viewActive, true);
      syncItem(run);
      updateCollectionPosition(run);
      notifyRootRefresh(run);
    })
  );
  def.lifecycle.onUnmounted(
    def.action('itemUnmounted', (run) => {
      run.set(viewActive, false);
      run.set(hovered, false);
      run.set(pressed, false);
      run.set(collectionIndex, -1);
      run.set(collectionTotal, 0);
      run.set(collectionFirst, false);
      run.set(collectionLast, false);
    })
  );

  def.anatomy.subscribeParts(SELECT_FAMILY, 'item', (run, parts) => {
    if (parts.length > 0) updateCollectionPosition(run);
  });

  def.expose.state('textCount', textCount);
  def.anatomy.subscribeParts(SELECT_FAMILY, 'item-text', (run, parts) => {
    if (parts.length === 0 || run.get(context).kind === 'none') {
      run.set(textCount, 0);
      return;
    }
    const items = run.anatomy.order.partsOf(SELECT_FAMILY, 'item');
    const i = items.indexOfId(run.anatomy.order.idOfSelf(SELECT_FAMILY));
    if (i >= 0) {
      run.set(
        textCount,
        run.anatomy.order.descendantsOf(SELECT_FAMILY, items.at(i), 'item-text').length
      );
      syncSnapshotEntry(run);
    }
  });
  def.expose.state('disabled', disabled);
  def.expose.state('hovered', hovered);
  def.expose.state('focused', focused);
  def.expose.state('focusVisible', focusVisible);
  def.expose.state('pressed', pressed);
  def.expose.state('active', active);
  def.expose.state('selected', selected);
  def.expose.state('value', liveValue);
  def.expose.state('textValue', liveTextValue);
  def.expose.state('liveValue', liveValue);
  def.expose.state('liveTextValue', liveTextValue);
  def.expose.state('liveDisabled', liveDisabled);
  def.expose.state('effectiveValue', effectiveValue);
  def.expose.state('effectiveTextValue', effectiveTextValue);
  def.expose.state('effectiveDisabled', effectiveDisabled);
  def.expose.state('snapshotEntry', snapshotEntry);
  def.expose.state('alignmentEntry', alignmentEntry);
  def.expose.state('collectionIndex', collectionIndex);
  def.expose.state('collectionTotal', collectionTotal);
  def.expose.state('collectionFirst', collectionFirst);
  def.expose.state('collectionLast', collectionLast);
  def.expose.method('focusSelf', focus.focusSelf);
  def.expose.action('getCollectionItem', getCollectionItem);
  def.expose.action('__collectionItem', readCollectionMeta);

  return {
    disabled,
    hovered,
    focused,
    focusVisible,
    pressed,
    active,
    selected,
  };
}

export const asSelectItem: AsHook<{
  disabled: StateHandle<boolean>;
  hovered: StateHandle<boolean>;
  focused: StateHandle<boolean>;
  focusVisible: StateHandle<boolean>;
  pressed: StateHandle<boolean>;
  active: StateHandle<boolean>;
  selected: StateHandle<boolean>;
}> = defineAsHook({
  name: 'as-select-item',
  setup: setupSelectItem,
});

const selectItem = definePrototype({
  name: 'base-select-item',
  setup() {
    asSelectItem();
    return (r) => r.el('div', {}, [r.slot()]);
  },
});

export default selectItem;
