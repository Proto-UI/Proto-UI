import {
  defineAsHook,
  definePrototype,
  equals,
  list,
  text,
  type ActionContext,
  type AsHook,
  type Definition,
  type StateHandle,
} from '@proto.ui/core/authoring';
import { FIELD_CONTEXT } from '../field/authoring';
import {
  SELECT_AUTHORING_CONTEXT,
  SELECT_CONTEXT,
  SELECT_FAMILY,
  SELECT_GROUP_FAMILY,
  type SelectContextValue,
} from './shared';

type SelectOpenActionInput = {
  open: boolean;
  reason: string;
  focusReason: string;
  entry: string;
};

type SelectValueActionInput = {
  value: string;
  textValue: string;
  reason: string;
};

type RootRecord = {
  value: string;
  textValue: string;
  disabled: boolean;
  index: number;
  total: number;
  first: boolean;
  last: boolean;
};

function setupSelectRoot(def: Definition) {
  def.anatomy.claim(SELECT_FAMILY, { role: 'root' });
  def.anatomy.claim(SELECT_GROUP_FAMILY, { role: 'root' });

  const props = def.props.define({
    open: { type: 'boolean', optional: true, empty: 'fallback' },
    defaultOpen: { type: 'boolean', default: false, empty: 'fallback' },
    value: { type: 'string', optional: true, empty: 'fallback' },
    defaultValue: { type: 'string', default: '', empty: 'fallback' },
    disabled: { type: 'boolean', default: false, empty: 'fallback' },
    readOnly: { type: 'boolean', default: false, empty: 'fallback' },
    closeOnSelect: { type: 'boolean', default: true, empty: 'fallback' },
  });

  const field = def.context.consumeOptional(FIELD_CONTEXT);
  const overTrigger = def.state.define<boolean>('overTrigger', { initialize: () => false });
  const reportPlacement = def.action<[boolean], void>('__reportPlacement', (run, next) =>
    run.set(overTrigger, next)
  );
  def.expose.action('__reportPlacement', reportPlacement);
  const rootId = def.state.define<string>('rootId', { initialize: () => '' });
  const collectionRevision = def.state.define<number>('collectionRevision', {
    initialize: () => 0,
  });
  const focusHandoff = def.state.define<number>('focusHandoff', { initialize: () => 0 });
  const focusHandoffBaseline = def.state.define<number>('focusHandoffBaseline', {
    initialize: () => 0,
  });
  const pendingOpen = def.state.define<boolean>('pendingOpen', { initialize: () => false });
  const open = def.state.define<boolean>('open', {
    initialize: (read) => {
      const controlled = read.get(props.open);
      return controlled.kind === 'present' ? controlled.value : read.get(props.defaultOpen);
    },
  });
  const lastOpen = def.state.define<boolean>('lastOpen', {
    initialize: (read) => read.get(open),
  });
  const value = def.state.define<string>('value', {
    initialize: (read) => {
      const controlled = read.get(props.value);
      return controlled.kind === 'present' ? controlled.value : read.get(props.defaultValue);
    },
  });
  const textValue = def.state.define<string>('textValue', { initialize: () => '' });
  const activeValue = def.state.define<string>('activeValue', { initialize: () => '' });
  const count = def.state.define<number>('count', { initialize: () => 0 });
  const requestReason = def.state.define<string>('requestReason', { initialize: () => '' });
  const requestFocusReason = def.state.define<string>('requestFocusReason', {
    initialize: () => '',
  });
  const requestEntry = def.state.define<string>('requestEntry', { initialize: () => '' });
  const pendingCommitReason = def.state.define<string>('pendingCommitReason', {
    initialize: () => 'programmatic',
  });

  const viewEpoch = def.state.define<number>('viewEpoch', { initialize: () => 0 });
  const openRequestSequence = def.state.define<number>('openRequestSequence', {
    initialize: () => 0,
  });
  const selectionSequence = def.state.define<number>('selectionSequence', { initialize: () => 0 });
  const pendingControlledChanges = def.state.define<number>('pendingControlledChanges', {
    initialize: () => 0,
  });
  const queuedControlledNotifications = def.state.define<number>('queuedControlledNotifications', {
    initialize: () => 0,
  });
  const valueRequestDepth = def.state.define<number>('valueRequestDepth', { initialize: () => 0 });
  const collectionSnapshot = def.state.define<string[]>('collectionSnapshot', {
    initialize: () => [],
  });
  /** Controlled value requests whose owner has not answered, by their sequence. */
  const unanswered = def.state.define<string[]>('unanswered', { initialize: () => [] });

  const pendingOpenEvent = def.state.define<number>('pendingOpenEvent', { initialize: () => 0 });
  const pendingValueEvent = def.state.define<number>('pendingValueEvent', { initialize: () => 0 });
  const openEventOpen = def.state.define<boolean>('openEventOpen', { initialize: () => false });
  const openEventReason = def.state.define<string>('openEventReason', { initialize: () => '' });
  const openEventFocusReason = def.state.define<string>('openEventFocusReason', {
    initialize: () => '',
  });
  const valueEventValue = def.state.define<string>('valueEventValue', { initialize: () => '' });
  const valueEventTextValue = def.state.define<string>('valueEventTextValue', {
    initialize: () => '',
  });
  const valueEventReason = def.state.define<string>('valueEventReason', {
    initialize: () => 'programmatic',
  });

  const controlledOpen = def.derive<boolean>(
    'controlledOpen',
    (read) => read.get(props.open).kind === 'present'
  );
  const controlledValue = def.derive<boolean>(
    'controlledValue',
    (read) => read.get(props.value).kind === 'present'
  );
  const disabled = def.derive<boolean>('disabled', (read) => {
    const owner = read.get(field);
    return read.get(props.disabled) || (owner.kind === 'some' && owner.value.disabled);
  });
  const readOnly = def.derive<boolean>('readOnly', (read) => {
    const owner = read.get(field);
    return read.get(props.readOnly) || (owner.kind === 'some' && owner.value.readOnly);
  });
  const closeOnSelect = def.derive<boolean>(
    'closeOnSelect',
    (read) => read.get(props.closeOnSelect) !== false
  );

  def.context.provide(SELECT_CONTEXT, (read): SelectContextValue => {
    const reason = read.get(requestReason);
    const focusReason = read.get(requestFocusReason);
    const entry = read.get(requestEntry);
    return {
      overTrigger: read.get(overTrigger),
      rootId: read.get(rootId),
      collectionRevision: read.get(collectionRevision),
      focusHandoff: read.get(focusHandoff),
      focusHandoffBaseline: read.get(focusHandoffBaseline),
      pendingOpen: read.get(pendingOpen),
      open: read.get(open),
      controlledOpen: read.get(controlledOpen),
      value: read.get(value),
      textValue: read.get(textValue),
      controlledValue: read.get(controlledValue),
      disabled: read.get(disabled),
      readOnly: read.get(readOnly),
      controlDisabled: read.get(props.disabled),
      controlReadOnly: read.get(props.readOnly),
      activeValue: read.get(activeValue),
      closeOnSelect: read.get(closeOnSelect),
      requestReason: reason,
      requestFocusReason: focusReason,
      requestEntry: entry,
    };
  });
  def.context.provide(SELECT_AUTHORING_CONTEXT, (read) => ({
    open: read.get(open),
    value: read.get(value),
    textValue: read.get(textValue),
    disabled: read.get(disabled),
  }));

  const openChange = def.expose.event<{
    open: boolean;
    reason: string;
    focusReason: string;
  }>('openChange');
  const valueChange = def.expose.event<{
    value: string;
    textValue: string;
    reason: string;
  }>('valueChange');

  const isUnanswered = (run: ActionContext, seq: number): boolean =>
    list.contains(run.get(unanswered), text.fromNumber(seq));
  const forgetRequest = (run: ActionContext, seq: number): void =>
    run.set(unanswered, list.without(run.get(unanswered), text.fromNumber(seq)));
  const cancelOutstandingAcceptances = (run: ActionContext): void => {
    run.set(pendingControlledChanges, 0);
    run.set(unanswered, []);
  };
  const notifyFieldChange = (run: ActionContext): void => {
    const triggers = run.anatomy.order.partsOf(SELECT_FAMILY, 'trigger');
    if (triggers.length !== 1) return;
    triggers.at(0).call('__fieldSelectChange');
  };
  const buildSnapshot = (run: ActionContext): string[] => {
    const parts = run.anatomy.order.partsOf(SELECT_FAMILY, 'item');
    return list.copy(parts.values('snapshotEntry'));
  };
  const resolveTextValue = (run: ActionContext, nextValue: string): string => {
    if (nextValue === '') return '';
    const matches = run.anatomy.order
      .partsOf(SELECT_FAMILY, 'item')
      .where('effectiveValue', nextValue);
    if (matches.length === 0) return '';
    return matches.at(0).get('effectiveTextValue');
  };
  const refreshSelectedText = (run: ActionContext): void => {
    const nextSnapshot = buildSnapshot(run);
    const parts = run.anatomy.order.partsOf(SELECT_FAMILY, 'item');
    if (equals(nextSnapshot, run.get(collectionSnapshot)) === false) {
      run.set(collectionSnapshot, nextSnapshot);
      run.set(collectionRevision, run.get(collectionRevision) + 1);
      run.set(count, parts.length);
    }
    const selectedValue = run.get(value);
    const nextTextValue = resolveTextValue(run, selectedValue);
    if (selectedValue !== '' && nextTextValue === '' && !run.get(open)) return;
    run.set(textValue, nextTextValue);
  };

  const selfRootIndex = (run: ActionContext): number => {
    const roots = run.anatomy.order.partsOf(SELECT_FAMILY, 'root');
    if (roots.length === 0) return -1;
    const selfId = run.anatomy.order.idOfSelf(SELECT_FAMILY);
    if (selfId === '') return roots.length === 1 ? 0 : -1;
    const found = roots.indexOfId(selfId);
    if (found >= 0) return found;
    return roots.length === 1 ? 0 : -1;
  };

  /** Reports one accepted change to the Field. The next one is a publication of its own. */
  const flushControlledNotifications = (run: ActionContext): void => {
    const queued = run.get(queuedControlledNotifications);
    if (run.get(valueRequestDepth) !== 0 || queued === 0) return;
    run.set(queuedControlledNotifications, queued - 1);
    notifyFieldChange(run);
    if (queued === 1) return;
    const rootIndex = selfRootIndex(run);
    if (rootIndex < 0) return;
    const roots = run.anatomy.order.partsOf(SELECT_FAMILY, 'root');
    roots.at(rootIndex).call('__flushNotifications');
  };
  const leaveValueRequest = (run: ActionContext, seq: number): void => {
    forgetRequest(run, seq);
    const depth = run.get(valueRequestDepth);
    run.set(valueRequestDepth, depth > 0 ? depth - 1 : 0);
  };

  const scheduleFlush = (
    run: ActionContext,
    kind: string,
    seq: number,
    epoch: number,
    controlled: boolean,
    previous: string
  ): void => {
    if (kind === 'open') run.set(pendingOpenEvent, seq);
    else run.set(pendingValueEvent, seq);
    const rootIndex = selfRootIndex(run);
    if (rootIndex < 0) {
      if (kind === 'value') {
        if (isUnanswered(run, seq))
          run.set(pendingControlledChanges, run.get(pendingControlledChanges) + 1);
        leaveValueRequest(run, seq);
        flushControlledNotifications(run);
      }
      return;
    }
    const roots = run.anatomy.order.partsOf(SELECT_FAMILY, 'root');
    roots.at(rootIndex).call('__flushEvents', kind, seq, epoch, controlled, previous);
  };

  const canSubmitOpen = (run: ActionContext): boolean => !run.get(disabled);
  const canSubmitValue = (run: ActionContext): boolean => {
    if (run.get(disabled) || run.get(readOnly)) return false;
    const triggers = run.anatomy.order.partsOf(SELECT_FAMILY, 'trigger');
    if (triggers.length !== 1) return true;
    const trigger = triggers.at(0);
    if (trigger.get('selectFieldDisabled') === true) return false;
    if (trigger.get('selectFieldReadOnly') === true) return false;
    return true;
  };
  const submitOpenRequest = (
    run: ActionContext,
    nextOpen: boolean,
    reason: string,
    focusReason: string,
    entry: string,
    controlledOpenNow: boolean
  ): void => {
    if (!canSubmitOpen(run)) return;
    const epoch = run.get(viewEpoch);
    const sequence = run.get(openRequestSequence) + 1;
    run.set(openRequestSequence, sequence);
    const isControlled = controlledOpenNow;
    const pending = isControlled && nextOpen && !run.get(open);
    run.set(pendingOpen, pending);
    run.set(
      focusHandoffBaseline,
      run.get(open) ? run.get(focusHandoffBaseline) : run.get(focusHandoff)
    );
    const nextActive = isControlled
      ? run.get(activeValue)
      : nextOpen
        ? run.get(open)
          ? run.get(activeValue)
          : run.get(value)
        : '';
    run.set(activeValue, nextActive);
    run.set(requestReason, reason);
    run.set(requestFocusReason, focusReason);
    run.set(requestEntry, nextOpen ? (entry === '' ? 'selected-or-first' : entry) : '');
    run.set(openEventOpen, nextOpen);
    run.set(openEventReason, reason);
    run.set(openEventFocusReason, focusReason);
    if (!isControlled) run.set(open, nextOpen);
    scheduleFlush(run, 'open', sequence, epoch, false, '');
  };

  const submitValueRequest = (
    run: ActionContext,
    nextValue: string,
    nextTextValue: string,
    reason: string,
    controlledValueNow: boolean
  ): void => {
    const previousValue = run.get(value);
    const epoch = run.get(viewEpoch);
    const selection = run.get(selectionSequence) + 1;
    run.set(selectionSequence, selection);
    const controlledRequest = controlledValueNow;
    if (controlledRequest)
      run.set(unanswered, list.append(run.get(unanswered), text.fromNumber(selection)));
    else cancelOutstandingAcceptances(run);
    run.set(valueRequestDepth, run.get(valueRequestDepth) + 1);
    run.set(activeValue, nextValue);
    run.set(requestReason, 'item.select');
    run.set(requestFocusReason, reason);
    run.set(valueEventValue, nextValue);
    run.set(valueEventTextValue, nextTextValue);
    run.set(valueEventReason, reason);
    if (!controlledRequest) {
      run.set(value, nextValue);
      run.set(textValue, nextTextValue !== '' ? nextTextValue : resolveTextValue(run, nextValue));
    }
    scheduleFlush(run, 'value', selection, epoch, controlledRequest, previousValue);
  };

  const flushEvents = def.action<[string, number, number, boolean, string], void>(
    '__flushEvents',
    (run, kind, seq, epoch, controlled, previous) => {
      if (epoch !== run.get(viewEpoch)) {
        if (kind === 'value') {
          leaveValueRequest(run, seq);
        }
        return;
      }
      const pending = kind === 'open' ? run.get(pendingOpenEvent) : run.get(pendingValueEvent);
      if (pending !== seq) {
        if (kind === 'value') {
          leaveValueRequest(run, seq);
          flushControlledNotifications(run);
        }
        return;
      }
      if (kind === 'open') run.set(pendingOpenEvent, 0);
      else run.set(pendingValueEvent, 0);
      const rootIndex = selfRootIndex(run);
      if (kind === 'open') {
        const nextOpen = run.get(openEventOpen);
        const reason = run.get(openEventReason);
        const focusReason = run.get(openEventFocusReason);
        if (rootIndex < 0) return;
        run.emit(openChange, {
          open: nextOpen,
          reason,
          focusReason:
            focusReason === 'keyboard' || focusReason === 'pointer' ? focusReason : 'programmatic',
        });
        return;
      }
      const reason = run.get(valueEventReason);
      const requestValue = {
        value: run.get(valueEventValue),
        textValue: run.get(valueEventTextValue),
        reason: reason === 'keyboard' || reason === 'pointer' ? reason : 'programmatic',
      };
      if (rootIndex < 0) {
        leaveValueRequest(run, seq);
        flushControlledNotifications(run);
        return;
      }
      const roots = run.anatomy.order.partsOf(SELECT_FAMILY, 'root');
      const rootPart = roots.at(rootIndex);
      run.emit(valueChange, requestValue);
      rootPart.call('__afterValueEvent', seq, epoch, controlled, previous);
    }
  );

  const afterValueEvent = def.action<[number, number, boolean, string], void>(
    '__afterValueEvent',
    (run, seq, epoch, controlled, previous) => {
      if (epoch === run.get(viewEpoch) && seq === run.get(selectionSequence)) {
        if (!controlled && run.get(value) !== previous) notifyFieldChange(run);
      }
      if (isUnanswered(run, seq))
        run.set(pendingControlledChanges, run.get(pendingControlledChanges) + 1);
      leaveValueRequest(run, seq);
      flushControlledNotifications(run);
    }
  );

  const flushNotifications = def.action('__flushNotifications', flushControlledNotifications);

  const syncControlledOpen = def.action('syncControlledOpen', (run) => {
    const controlled = run.get(props.open);
    if (controlled.kind === 'present') {
      if (run.get(open) !== controlled.value) run.set(open, controlled.value);
    } else {
      run.set(pendingOpen, false);
    }
  });
  def.observe(props.open, syncControlledOpen);

  const openChanged = def.action('openChanged', (run) => {
    const previous = run.get(lastOpen);
    const next = run.get(open);
    if (previous === next) return;
    run.set(lastOpen, next);
    if (previous && !next) {
      run.set(focusHandoffBaseline, run.get(focusHandoff));
      run.set(pendingOpen, false);
    }
    if (next) {
      run.set(pendingOpen, false);
      run.set(activeValue, run.get(value));
    } else {
      run.set(activeValue, '');
      run.set(requestEntry, '');
    }
  });
  def.observe(open, openChanged);

  const syncControlledValue = def.action('syncControlledValue', (run) => {
    const controlled = run.get(props.value);
    if (controlled.kind !== 'present') {
      cancelOutstandingAcceptances(run);
      return;
    }
    const previousValue = run.get(value);
    const nextValue = controlled.value;
    run.set(value, nextValue);
    run.set(textValue, resolveTextValue(run, nextValue));
    if (nextValue !== previousValue) {
      run.set(focusHandoffBaseline, run.get(focusHandoff));
      const waiting = run.get(unanswered);
      const latest = list.at(waiting, waiting.length - 1, '');
      if (latest !== '') {
        run.set(unanswered, list.without(waiting, latest));
        run.set(queuedControlledNotifications, run.get(queuedControlledNotifications) + 1);
      } else if (run.get(pendingControlledChanges) > 0) {
        run.set(pendingControlledChanges, run.get(pendingControlledChanges) - 1);
        run.set(queuedControlledNotifications, run.get(queuedControlledNotifications) + 1);
      }
    }
    flushControlledNotifications(run);
  });
  def.observe(props.value, syncControlledValue);

  const created = def.action('created', (run) => {
    const id = run.anatomy.order.idOfSelf(SELECT_FAMILY);
    const suffix =
      text.sliceUtf16(id, 0, 9) === 'pui-part-' ? text.sliceUtf16(id, 9, text.utf16Length(id)) : id;
    run.set(rootId, 'pui-select-' + suffix);
  });
  def.lifecycle.onCreated(created);

  const mounted = def.action('mounted', (run) => {
    run.set(viewEpoch, run.get(viewEpoch) + 1);
    run.set(pendingControlledChanges, 0);
    run.set(queuedControlledNotifications, 0);
    run.set(valueRequestDepth, 0);
    run.set(unanswered, []);
    refreshSelectedText(run);
  });
  def.lifecycle.onMounted(mounted);

  const retireView = def.action('retireView', (run) => {
    run.set(viewEpoch, run.get(viewEpoch) + 1);
    run.set(openRequestSequence, run.get(openRequestSequence) + 1);
    run.set(pendingOpen, false);
    run.set(focusHandoffBaseline, run.get(focusHandoff));
    run.set(pendingOpenEvent, 0);
    run.set(pendingValueEvent, 0);
    run.set(pendingControlledChanges, 0);
    run.set(queuedControlledNotifications, 0);
    run.set(valueRequestDepth, 0);
    run.set(unanswered, []);
  });
  def.lifecycle.onUnmounted(retireView);
  def.lifecycle.onBeforeDispose(retireView);

  def.anatomy.subscribeParts(SELECT_FAMILY, 'item', (run) => refreshSelectedText(run));

  const requestOpen = def.action<[SelectOpenActionInput], boolean>(
    'requestOpen',
    (run, request) => {
      const nextOpen = request.open === true;
      const reason = request.reason === '' ? 'programmatic' : request.reason;
      const focusReason =
        request.focusReason === 'keyboard' || request.focusReason === 'pointer'
          ? request.focusReason
          : '';
      const entry =
        request.entry === 'selected-or-first' || request.entry === 'selected-or-last'
          ? request.entry
          : '';
      if (canSubmitOpen(run) === false) return false;
      submitOpenRequest(run, nextOpen, reason, focusReason, entry, run.get(controlledOpen));
      return true;
    }
  );
  const requestValue = def.action<[SelectValueActionInput], boolean>(
    'requestValue',
    (run, request) => {
      const reason =
        request.reason === 'keyboard' || request.reason === 'pointer'
          ? request.reason
          : 'programmatic';
      if (canSubmitValue(run) === false) return false;
      submitValueRequest(run, request.value, request.textValue, reason, run.get(controlledValue));
      return true;
    }
  );
  const __requestValue = def.action<[string, string, string], void>(
    '__requestValue',
    (run, nextValue, nextTextValue, reason) => {
      const normalized = reason === 'keyboard' || reason === 'pointer' ? reason : 'programmatic';
      submitValueRequest(run, nextValue, nextTextValue, normalized, run.get(controlledValue));
    }
  );
  // A Form takes its first value back. That is no choice of the user, so only an owner is asked.
  const __resetValue = def.action<[string], void>('__resetValue', (run, initial) => {
    if (run.get(controlledValue)) {
      submitValueRequest(run, initial, '', 'programmatic', true);
      return;
    }
    cancelOutstandingAcceptances(run);
    run.set(value, initial);
    run.set(textValue, resolveTextValue(run, initial));
    if (run.get(open)) run.set(activeValue, initial);
  });
  const commit = def.action<[string], boolean>('commit', (run, nextValue) => {
    const rawReason = run.get(pendingCommitReason);
    const reason = rawReason === 'keyboard' || rawReason === 'pointer' ? rawReason : 'programmatic';
    if (canSubmitValue(run) === false) return false;
    submitValueRequest(
      run,
      nextValue,
      resolveTextValue(run, nextValue),
      reason,
      run.get(controlledValue)
    );
    return true;
  });
  const __requestOpen = def.action<[boolean, string, string, string], void>(
    '__requestOpen',
    (run, nextOpen, reason, focusReason, entry) => {
      const normalizedReason = reason === '' ? 'programmatic' : reason;
      const normalizedFocus =
        focusReason === 'keyboard' || focusReason === 'pointer' ? focusReason : '';
      const normalizedEntry =
        entry === 'selected-or-first' || entry === 'selected-or-last' ? entry : '';
      submitOpenRequest(
        run,
        nextOpen === true,
        normalizedReason,
        normalizedFocus,
        normalizedEntry,
        run.get(controlledOpen)
      );
    }
  );
  const __setCommitReason = def.action<[string], void>('__setCommitReason', (run, reason) => {
    run.set(
      pendingCommitReason,
      reason === 'keyboard' || reason === 'pointer' ? reason : 'programmatic'
    );
  });
  const __setActiveValue = def.action<[string, boolean], void>(
    '__setActiveValue',
    (run, nextValue, focused) => {
      run.set(activeValue, nextValue);
      if (focused && (run.get(open) || run.get(pendingOpen))) {
        run.set(focusHandoff, run.get(focusHandoff) + 1);
      }
    }
  );
  const __clearActiveValue = def.action<[string], void>('__clearActiveValue', (run, nextValue) => {
    if (run.get(activeValue) === nextValue) run.set(activeValue, '');
  });
  const __recordFocusHandoff = def.action<[], void>('__recordFocusHandoff', (run) => {
    if (!run.get(open) && !run.get(pendingOpen)) return;
    run.set(focusHandoff, run.get(focusHandoff) + 1);
  });
  def.view.boundary({ onFocusOutside: __recordFocusHandoff });
  const __retireFocusHandoff = def.action<[number, string, boolean, string], void>(
    '__retireFocusHandoff',
    (run, handoff, expectedRootId, expectedOpen, expectedValue) => {
      if (
        run.get(rootId) !== expectedRootId ||
        run.get(open) !== expectedOpen ||
        run.get(value) !== expectedValue
      )
        return;
      if (run.get(focusHandoffBaseline) >= handoff) return;
      run.set(focusHandoffBaseline, handoff);
    }
  );
  const __pointerMove = def.action<[string], void>('__pointerMove', (run, itemId) => {
    if (!run.get(open) || run.get(disabled)) return;
    const items = run.anatomy.order.partsOf(SELECT_FAMILY, 'item');
    const index = items.indexOfId(itemId);
    if (index < 0) return;
    const item = items.at(index);
    if (item.get('liveDisabled') === true || item.get('disabled') === true) return;
    item.focusSelf({ reason: 'pointer', preventScroll: true });
  });
  const refresh = def.action<[], void>('__refreshSelectedText', (run) => refreshSelectedText(run));
  const openDropdown = def.action<[reason?: string], void>(
    'openDropdown',
    (run, reason = 'programmatic') =>
      submitOpenRequest(
        run,
        true,
        reason === '' ? 'programmatic' : reason,
        'programmatic',
        '',
        run.get(controlledOpen)
      )
  );
  const close = def.action<[reason?: string], void>('close', (run, reason = 'programmatic') =>
    submitOpenRequest(
      run,
      false,
      reason === '' ? 'programmatic' : reason,
      'programmatic',
      '',
      run.get(controlledOpen)
    )
  );
  const toggle = def.action<[reason?: string], void>('toggle', (run, reason = 'programmatic') =>
    submitOpenRequest(
      run,
      !run.get(open),
      reason === '' ? 'programmatic' : reason,
      'programmatic',
      '',
      run.get(controlledOpen)
    )
  );
  const getCollectionCount = def.action<[], number>(
    'getCollectionCount',
    (run) => run.anatomy.order.partsOf(SELECT_FAMILY, 'item').length
  );

  def.expose.state('open', open);
  def.expose.state('value', value);
  def.expose.state('textValue', textValue);
  def.expose.state('disabled', disabled);
  def.expose.state('readOnly', readOnly);
  def.expose.state('closeOnSelect', closeOnSelect);
  def.expose.state('activeValue', activeValue);
  def.expose.state('pendingOpen', pendingOpen);
  def.expose.state('rootId', rootId);
  def.expose.state('count', count);
  def.expose.action('requestOpen', requestOpen, { legacyRequest: true });
  def.expose.action('requestValue', requestValue, { legacyRequest: true });
  def.expose.action('commit', commit);
  def.expose.action('__requestOpen', __requestOpen);
  def.expose.action('__requestValue', __requestValue);
  def.expose.action('__resetValue', __resetValue);
  def.expose.action('__setCommitReason', __setCommitReason);
  def.expose.action('__setActiveValue', __setActiveValue);
  def.expose.action('__clearActiveValue', __clearActiveValue);
  def.expose.action('__recordFocusHandoff', __recordFocusHandoff);
  def.expose.action('__retireFocusHandoff', __retireFocusHandoff);
  def.expose.action('__pointerMove', __pointerMove);
  def.expose.action('__flushEvents', flushEvents);
  def.expose.action('__afterValueEvent', afterValueEvent);
  def.expose.action('__flushNotifications', flushNotifications);
  def.expose.action('__refreshSelectedText', refresh);
  def.expose.action('openDropdown', openDropdown, { legacyRequest: true });
  def.expose.action('close', close, { legacyRequest: true });
  def.expose.action('toggle', toggle, { legacyRequest: true });
  def.expose.action('getCollectionCount', getCollectionCount);
  const itemAt = def.action<[number], RootRecord>('collectionItemAt', (run, index) => {
    const items = run.anatomy.order.partsOf(SELECT_FAMILY, 'item');
    const item = items.at(index);
    return {
      value: item.get('effectiveValue'),
      textValue: item.get('effectiveTextValue'),
      disabled: item.get('effectiveDisabled'),
      index,
      total: items.length,
      first: index === 0,
      last: index === items.length - 1,
    };
  });
  def.expose.action('__collectionItemAt', itemAt);
  // 旧 Collection 消费者在同一次同步读取中取得有序的记录列表。
  def.expose.value(
    'getCollectionItems',
    function (this: {
      getCollectionCount(): number;
      __collectionItemAt(index: number): RootRecord;
    }) {
      const total = this.getCollectionCount();
      let result: RootRecord[] = [];
      for (let i = 0; i < total; i += 1) result = [...result, this.__collectionItemAt(i)];
      return result;
    }
  );

  return { open, value, textValue };
}

export const asSelectRoot: AsHook<{
  open: StateHandle<boolean>;
  value: StateHandle<string>;
  textValue: StateHandle<string>;
}> = defineAsHook({
  name: 'as-select-root',
  setup: setupSelectRoot,
});

const selectRoot = definePrototype({
  name: 'base-select-root',
  setup() {
    asSelectRoot();
    return (r) => r.el('div', {}, [r.slot()]);
  },
});

export default selectRoot;
