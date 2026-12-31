import {
  asAccessible,
  equals,
  list,
  text,
  type ActionContext,
  type Definition,
  type Option,
  type Presence,
  type ReadContext,
} from '@proto.ui/core/authoring';
import { asRootLabel } from '../behaviors/root-label.proto';
import { CALENDAR_NAVIGATION_CONTEXT } from './authoring';
import { addMonths, dateAvailable, monthDays, ordinal, weekIndex } from './civil';
import {
  calendarRangeAvailable,
  calendarRangeNights,
  calendarSelectionKey,
  calendarValuesAvailable,
  isCalendarRange,
  isCalendarValues,
  normalizeCalendarRange,
  normalizeCalendarValues,
} from './selection';
import { CALENDAR_CONTEXT, CALENDAR_FAMILY, initial, type CalendarContext } from './shared';
import type {
  CalendarRange,
  CalendarRootProps,
  CalendarSelectionCapture,
  CalendarSelectionMode,
  CalendarSelectionReason,
} from './types';

type CalendarCollectionItem = {
  value: string;
  disabled: boolean;
  index: number;
  total: number;
  first: boolean;
  last: boolean;
};

function supplied<T>(input: Presence<T>) {
  return input.kind === 'present' ? input.value : undefined;
}

export function setupRoot(def: Definition) {
  def.anatomy.claim(CALENDAR_FAMILY, { role: 'root' });
  const collectionCount = def.state.define<number>('collectionCount', { initialize: () => 0 });
  const syncCount = def.action('syncCount', (run) => {
    run.set(collectionCount, run.anatomy.order.partsOf(CALENDAR_FAMILY, 'day').length);
  });
  def.anatomy.subscribeParts(CALENDAR_FAMILY, 'day', syncCount);
  def.lifecycle.onMounted(syncCount);
  def.expose.state('count', collectionCount);
  const getCollectionCount = def.action<[], number>(
    'getCollectionCount',
    (run) => run.anatomy.order.partsOf(CALENDAR_FAMILY, 'day').length
  );
  def.expose.action('getCollectionCount', getCollectionCount);
  const itemAt = def.action<[number], CalendarCollectionItem>('collectionItemAt', (run, index) => {
    const days = run.anatomy.order.partsOf(CALENDAR_FAMILY, 'day');
    const day = days.at(index);
    return {
      value: day.get('date'),
      disabled: day.get('disabled'),
      index,
      total: days.length,
      first: index === 0,
      last: index === days.length - 1,
    };
  });
  def.expose.action('__collectionItemAt', itemAt);
  def.expose.value(
    'getCollectionItems',
    function (this: {
      getCollectionCount(): number;
      __collectionItemAt(index: number): CalendarCollectionItem;
    }) {
      const total = this.getCollectionCount();
      let result: CalendarCollectionItem[] = [];
      for (let i = 0; i < total; i += 1) result = [...result, this.__collectionItemAt(i)];
      return result;
    }
  );
  const { disabled: disabledProp, a11yLabel } = asRootLabel();
  const limit = { integer: true, min: 0, max: 9007199254740991 };
  const rangeFields = {
    from: { type: 'string', optional: true },
    to: { type: 'string', optional: true },
  } as const;
  const props = def.props.define({
    mode: { type: 'enum', options: ['single', 'multiple', 'range'], default: 'single' },
    value: { type: 'string', optional: true },
    defaultValue: { type: 'string', default: '' },
    values: { type: 'string-list', optional: true },
    defaultValues: { type: 'string-list', default: [] },
    range: { type: 'object', optional: true, fields: rangeFields },
    defaultRange: { type: 'object', optional: true, fields: rangeFields },
    minSelected: { type: 'number', constraints: limit, default: 0 },
    maxSelected: { type: 'number', constraints: limit, optional: true },
    minNights: { type: 'number', constraints: limit, default: 0 },
    maxNights: { type: 'number', constraints: limit, optional: true },
    month: { type: 'string', optional: true },
    defaultMonth: { type: 'string', optional: true },
    min: { type: 'string', default: '' },
    max: { type: 'string', default: '' },
    unavailable: { type: 'string-list', optional: true, empty: 'fallback' },
    readOnly: { type: 'boolean', default: false },
    weekStartsOn: { type: 'number', default: 0 },
    fixedWeeks: { type: 'boolean', default: false },
    today: { type: 'string', default: '' },
    locale: { type: 'string', default: 'en-US' },
    direction: { type: 'enum', options: ['ltr', 'rtl'], default: 'ltr' },
  });
  const policy = (read: ReadContext): CalendarRootProps => ({
    minSelected: read.get(props.minSelected),
    maxSelected: supplied(read.get(props.maxSelected)),
    minNights: read.get(props.minNights),
    maxNights: supplied(read.get(props.maxNights)),
    min: read.get(props.min),
    max: read.get(props.max),
    unavailable: supplied(read.get(props.unavailable)),
  });
  const value = def.state.define<string>('value', { initialize: () => '' });
  const mode = def.state.define<string>('mode', { initialize: () => 'single' });
  const selectedCount = def.state.define<number>('selectedCount', { initialize: () => 0 });
  const rangeComplete = def.state.define<boolean>('rangeComplete', { initialize: () => false });
  const month = def.state.define<string>('month', { initialize: () => '1970-01' });
  const label = def.state.define<string>('a11yLabel', { initialize: () => 'Calendar' });
  const disabled = def.state.define<boolean>('disabled', { initialize: () => false });
  const direction = def.state.define<string>('direction', { initialize: () => 'ltr' });
  const weekCount = def.state.define<number>('weekCount', { initialize: () => 5 });
  const snapshot = def.state.define<CalendarContext>('calendar', { initialize: () => initial });
  const a11y = asAccessible();
  a11y.role('group');
  a11y.name(label);
  def.context.provide(CALENDAR_CONTEXT, (read) => read.get(snapshot));
  def.context.provide(CALENDAR_NAVIGATION_CONTEXT, (read) => {
    const state = read.get(snapshot);
    return {
      disabled: state.disabled,
      previousMonth: state.previousMonth,
      nextMonth: state.nextMonth,
    };
  });
  def.expose.state('value', value);
  def.expose.state('mode', mode);
  def.expose.state('selectedCount', selectedCount);
  def.expose.state('rangeComplete', rangeComplete);
  def.expose.state('month', month);
  def.expose.state('disabled', disabled);
  def.expose.state('direction', direction);
  def.expose.state('weekCount', weekCount);
  const valueChange = def.expose.event<{ value: string }>('valueChange');
  const valuesChange = def.expose.event<{ values: string[] }>('valuesChange', { legacyCopy: true });
  const rangeChange = def.expose.event<{ range: CalendarRange }>('rangeChange', {
    legacyCopy: true,
  });
  const monthChange = def.expose.event<{ month: string }>('monthChange');
  const activeView = def.state.define<boolean>('__authoring_activeView', {
    initialize: () => false,
  });
  const viewEpoch = def.state.define<number>('__authoring_viewEpoch', { initialize: () => 0 });
  const pendingNavigation = def.state.define<
    Option<{ month: string; date: string; fromMonth: string }>
  >('__authoring_pendingNavigation', { initialize: () => ({ kind: 'none' }) });
  const focusRequestId = def.state.define<number>('__authoring_focusRequest', {
    initialize: () => 0,
  });
  const values = def.state.define<string[]>('__authoring_values', { initialize: () => [] });
  const range = def.state.define<CalendarRange>('__authoring_range', { initialize: () => ({}) });
  const selectionId = def.state.define<number>('__authoring_selectionId', { initialize: () => 0 });
  const pendingSelection = def.state.define<
    Option<{
      id: number;
      mode: CalendarSelectionMode;
      expected: readonly string[];
      previous: readonly string[];
      complete: boolean;
      reason: CalendarSelectionReason;
      allowMinimumProgress: boolean;
      proposalDelivered: boolean;
      nextValue: string;
      nextValues: readonly string[];
      nextRange: CalendarRange;
      active: string;
    }>
  >('__authoring_pendingSelection', { initialize: () => ({ kind: 'none' }) });
  const selectionCaptures =
    def.callbacks<[Readonly<{ id: number; viewEpoch: number }>]>('selectionCaptures');
  const selectionObservers = def.callbacks<[number]>('selectionObservers');
  const onSelectionRequest = (observe: (run: ActionContext, id: number) => void) =>
    selectionObservers.subscribe(observe);
  const registerSelectionCapture = (capture: CalendarSelectionCapture) =>
    selectionCaptures.subscribe(capture);
  def.expose.value('registerSelectionCapture', registerSelectionCapture);
  def.expose.method(
    'getValues',
    def.action('getValues', (run) => list.copy(run.get(values))),
    { disposed: [] }
  );
  def.expose.method(
    'getRange',
    def.action<[], CalendarRange>('getRange', (run) => {
      const current = run.get(range);
      return { ...current };
    }),
    { disposed: {} }
  );
  const publish = (run: ActionContext, active?: string) => {
    const old = run.get(snapshot);
    const p = policy(run);
    const start = run.get(props.weekStartsOn);
    const fixed = run.get(props.fixedWeeks);
    const today = run.get(props.today);
    let next: CalendarContext = {
      mode: run.get(props.mode),
      value: run.get(value),
      values: run.get(values),
      range: run.get(range),
      selectionRequestId: run.get(selectionId),
      selectionCommit: old.selectionCommit,
      month: run.get(month),
      previousMonth: text.sliceUtf16(addMonths(run.get(month) + '-01', -1), 0, 7),
      nextMonth: text.sliceUtf16(addMonths(run.get(month) + '-01', 1), 0, 7),
      min: p.min ?? '',
      max: p.max ?? '',
      unavailable: [...(p.unavailable ?? [])],
      disabled: run.get(disabledProp),
      readOnly: run.get(props.readOnly),
      weekStartsOn: weekIndex(start),
      fixedWeeks: fixed,
      weekCount: monthDays(run.get(month), start, fixed).length / 7,
      today: today === '' || ordinal(today) >= 0 ? today : old.today,
      locale: run.get(props.locale) === '' ? 'en-US' : run.get(props.locale),
      direction: run.get(props.direction),
      active: active ?? old.active,
      focusRequest: null,
    };
    const proposalState = run.get(pendingSelection);
    if (proposalState.kind === 'some') {
      const pending = proposalState.value;
      const key = calendarSelectionKey(next.mode, next.value, next.values, next.range);
      const eligible =
        !next.disabled &&
        !next.readOnly &&
        next.mode === pending.mode &&
        (next.mode === 'multiple'
          ? calendarValuesAvailable(next.values, p, pending.allowMinimumProgress)
          : next.mode === 'range'
            ? calendarRangeAvailable(next.range, p)
            : dateAvailable(next.value, next.min, next.max, next.unavailable));
      if (eligible && equals(key, pending.expected)) {
        if (pending.proposalDelivered) {
          next = {
            ...next,
            selectionCommit: {
              id: pending.id,
              complete: pending.complete,
              reason: pending.reason,
            },
          };
          run.set(pendingSelection, { kind: 'none' });
        }
      } else if (
        next.disabled ||
        next.readOnly ||
        next.mode !== pending.mode ||
        !equals(key, pending.previous)
      ) {
        run.set(pendingSelection, { kind: 'none' });
      }
    }
    run.set(mode, next.mode);
    run.set(
      selectedCount,
      next.mode === 'multiple'
        ? next.values.length
        : next.mode === 'range'
          ? (next.range.to ?? '') !== ''
            ? calendarRangeNights(next.range) + 1
            : (next.range.from ?? '') !== ''
              ? 1
              : 0
          : next.value !== ''
            ? 1
            : 0
    );
    run.set(
      rangeComplete,
      next.mode === 'range' && (next.range.from ?? '') !== '' && (next.range.to ?? '') !== ''
    );
    run.set(weekCount, next.weekCount);
    const navigation = run.get(pendingNavigation);
    const acceptedNavigation =
      navigation.kind === 'some' && navigation.value.month === next.month && !next.disabled;
    if (acceptedNavigation) next = { ...next, active: navigation.value.date };
    if (
      navigation.kind === 'some' &&
      (acceptedNavigation || next.disabled || next.month !== navigation.value.fromMonth)
    )
      run.set(pendingNavigation, { kind: 'none' });
    const selectedDate =
      next.mode === 'multiple'
        ? (next.values[0] ?? '')
        : next.mode === 'range'
          ? (next.range.from ?? '')
          : next.value;
    const available = (date: string) =>
      text.sliceUtf16(date, 0, 7) === next.month &&
      dateAvailable(date, next.min, next.max, next.unavailable);
    if (!available(next.active)) {
      let candidate = selectedDate;
      if (!available(candidate)) {
        candidate = '';
        const days = monthDays(next.month, next.weekStartsOn, next.fixedWeeks);
        for (let i = 0; i < days.length; i++) {
          if (available(days[i])) {
            candidate = days[i];
            break;
          }
        }
      }
      next = { ...next, active: candidate };
    }
    if (acceptedNavigation && next.active !== '') {
      const days = run.anatomy.order.partsOf(CALENDAR_FAMILY, 'day');
      for (let i = 0; i < days.length; i++) {
        if (days.at(i).get('focused')) {
          const id = run.get(focusRequestId) + 1;
          run.set(focusRequestId, id);
          next = { ...next, focusRequest: { id, date: next.active } };
          break;
        }
      }
    }
    run.set(snapshot, next);
  };
  const requestMonth = (run: ActionContext, next: string, navigationDate = '') => {
    if (!run.get(activeView) || run.get(disabledProp) || ordinal(next + '-01') < 0) return false;
    const c = run.get(snapshot);
    const validNavigation =
      navigationDate !== '' &&
      text.sliceUtf16(navigationDate, 0, 7) === next &&
      dateAvailable(navigationDate, c.min, c.max, c.unavailable);
    if (validNavigation) {
      run.set(pendingNavigation, {
        kind: 'some',
        value: { month: next, date: navigationDate, fromMonth: run.get(month) },
      });
    } else run.set(pendingNavigation, { kind: 'none' });
    if (next === run.get(month)) {
      if (validNavigation) publish(run);
      return validNavigation;
    }
    if (run.get(props.month).kind === 'omitted') run.set(month, next);
    publish(run);
    run.emit(monthChange, { month: next });
    return true;
  };
  def.expose.method('requestMonth', def.action('requestMonth', requestMonth), { disposed: false });
  def.expose.method('navigate', def.action('navigate', requestMonth));
  const requestSelection = (
    run: ActionContext,
    nextValue: string,
    nextValues: string[],
    nextRange: CalendarRange,
    reason: CalendarSelectionReason,
    active?: string
  ) => {
    if (!run.get(activeView)) return false;
    const epoch = run.get(viewEpoch);
    const c = run.get(snapshot);
    const p = policy(run);
    const previous = calendarSelectionKey(c.mode, c.value, c.values, c.range);
    const expected = calendarSelectionKey(c.mode, nextValue, nextValues, nextRange);
    const allowMinimumProgress =
      c.mode === 'multiple' &&
      typeof active === 'string' &&
      nextValues.length === c.values.length + 1;
    if (c.disabled || c.readOnly || equals(expected, previous)) return false;
    if (
      c.mode === 'multiple'
        ? !calendarValuesAvailable(nextValues, p, allowMinimumProgress)
        : c.mode === 'range'
          ? !calendarRangeAvailable(nextRange, p)
          : !dateAvailable(nextValue, c.min, c.max, c.unavailable)
    )
      return false;
    const id = run.get(selectionId) + 1;
    selectionCaptures.dispatch(run, { id, viewEpoch: epoch });
    if (
      !run.isCurrentView() ||
      !run.get(activeView) ||
      run.get(viewEpoch) !== epoch ||
      run.get(selectionId) + 1 !== id
    )
      return false;
    selectionObservers.dispatch(run, id);
    run.set(selectionId, id);
    run.set(pendingSelection, {
      kind: 'some',
      value: {
        id,
        mode: c.mode,
        previous,
        expected,
        complete:
          c.mode === 'single' ||
          (c.mode === 'range' && (nextRange.from ?? '') !== '' && (nextRange.to ?? '') !== ''),
        reason,
        allowMinimumProgress,
        proposalDelivered: false,
        nextValue,
        nextValues,
        nextRange,
        active: active ?? '',
      },
    });
    run.set(pendingNavigation, { kind: 'none' });
    run.set(snapshot, { ...c, selectionRequestId: id });
    return true;
  };
  // 先提交请求和捕获的会话。上下文监听器重入时，只有最新请求能发出提案。
  const proposal = def.state.define<number>('__authoring_proposal', { initialize: () => 0 });
  def.observe(
    selectionId,
    def.action('deliverSelection', (run) => {
      const pending = run.get(pendingSelection);
      if (pending.kind === 'none' || !run.get(activeView)) return;
      const id = pending.value.id;
      const mode = pending.value.mode;
      const nextValue = pending.value.nextValue;
      const nextValues = pending.value.nextValues;
      const nextRange = pending.value.nextRange;
      const active = pending.value.active;
      if (id !== run.get(selectionId) || id === run.get(proposal)) return;
      run.set(proposal, id);
      if (mode === 'multiple') {
        if (run.get(props.values).kind === 'omitted') run.set(values, list.copy(nextValues));
      } else if (mode === 'range') {
        if (run.get(props.range).kind === 'omitted') run.set(range, nextRange);
      } else if (run.get(props.value).kind === 'omitted') run.set(value, nextValue);
      publish(run, active === '' ? undefined : active);
      if (active !== '' && text.sliceUtf16(active, 0, 7) !== run.get(month))
        requestMonth(run, text.sliceUtf16(active, 0, 7), active);
      if (mode === 'multiple') run.emit(valuesChange, { values: list.copy(nextValues) });
      else if (mode === 'range') run.emit(rangeChange, { range: { ...nextRange } });
      else run.emit(valueChange, { value: nextValue });
    })
  );
  def.expose.method(
    'requestValues',
    def.action('requestValues', (run, next: readonly string[]) => {
      if (!run.get(activeView) || run.get(props.mode) !== 'multiple' || !isCalendarValues(next))
        return false;
      return requestSelection(
        run,
        run.get(value),
        normalizeCalendarValues(next),
        run.get(range),
        'programmatic'
      );
    }),
    { disposed: false }
  );
  def.expose.method(
    'requestRange',
    def.action('requestRange', (run, next: CalendarRange) => {
      if (!run.get(activeView) || run.get(props.mode) !== 'range' || !isCalendarRange(next))
        return false;
      return requestSelection(
        run,
        run.get(value),
        list.copy(run.get(values)),
        normalizeCalendarRange(next),
        'programmatic'
      );
    }),
    { disposed: false }
  );
  def.expose.method(
    'requestValue',
    def.action(
      'requestValue',
      (run, next: string, inputReason: CalendarSelectionReason = 'programmatic') => {
        if (!run.get(activeView) || typeof next !== 'string' || ordinal(next) < 0) return false;
        const c = run.get(snapshot);
        if (!dateAvailable(next, c.min, c.max, c.unavailable)) return false;
        const reason =
          inputReason === 'pointer' || inputReason === 'keyboard' ? inputReason : 'programmatic';
        if (c.mode === 'multiple') {
          const nextValues = list.contains(c.values, next)
            ? list.without(c.values, next)
            : normalizeCalendarValues(list.append(c.values, next));
          return requestSelection(run, c.value, nextValues, c.range, reason, next);
        }
        if (c.mode === 'range') {
          const nextRange =
            (c.range.from ?? '') === '' || (c.range.to ?? '') !== ''
              ? { from: next }
              : normalizeCalendarRange({ from: c.range.from, to: next });
          return requestSelection(run, c.value, list.copy(c.values), nextRange, reason, next);
        }
        return requestSelection(run, next, list.copy(c.values), c.range, reason, next);
      }
    ),
    { disposed: false }
  );
  // 提案事件送达后，只有仍属于当前请求的接受结果才能完成选择。
  def.observe(
    proposal,
    def.action('completeSelection', (run) => {
      const pending = run.get(pendingSelection);
      if (pending.kind === 'none' || pending.value.id !== run.get(proposal)) return;
      const request = pending.value;
      run.set(pendingSelection, {
        kind: 'some',
        value: { ...request, proposalDelivered: true },
      });
      publish(run);
    })
  );
  const sync = (run: ActionContext, created = false) => {
    run.set(activeView, true);
    const owned = supplied(run.get(props.value));
    if (created || typeof owned === 'string') run.set(value, owned ?? run.get(props.defaultValue));
    const nextValues =
      supplied(run.get(props.values)) ?? (created ? run.get(props.defaultValues) : undefined);
    if (isCalendarValues(nextValues)) run.set(values, normalizeCalendarValues(nextValues));
    const nextRange =
      supplied(run.get(props.range)) ??
      (created ? supplied(run.get(props.defaultRange)) : undefined);
    if (isCalendarRange(nextRange)) run.set(range, normalizeCalendarRange(nextRange));
    const ownedMonth = supplied(run.get(props.month));
    if (created || typeof ownedMonth === 'string') {
      const selectionMode = run.get(props.mode);
      const selectedDate =
        selectionMode === 'multiple'
          ? (run.get(values)[0] ?? '')
          : selectionMode === 'range'
            ? (run.get(range).from ?? '')
            : run.get(value);
      const preferred = selectedDate !== '' ? selectedDate : run.get(props.today);
      const candidate =
        ownedMonth ?? supplied(run.get(props.defaultMonth)) ?? text.sliceUtf16(preferred, 0, 7);
      run.set(month, ordinal(`${candidate}-01`) >= 0 ? candidate : '1970-01');
    }
    run.set(label, run.get(a11yLabel) === '' ? 'Calendar' : run.get(a11yLabel));
    run.set(disabled, run.get(disabledProp));
    run.set(direction, run.get(props.direction));
    publish(run);
  };
  def.lifecycle.onCreated(def.action('initializeCalendar', (run) => sync(run, true)));
  const syncOwner = def.action('syncCalendar', (run) => sync(run));
  def.lifecycle.onMounted(syncOwner);
  def.observe(
    [
      disabledProp,
      a11yLabel,
      props.mode,
      props.value,
      props.defaultValue,
      props.values,
      props.defaultValues,
      props.range,
      props.defaultRange,
      props.minSelected,
      props.maxSelected,
      props.minNights,
      props.maxNights,
      props.month,
      props.defaultMonth,
      props.min,
      props.max,
      props.unavailable,
      props.readOnly,
      props.weekStartsOn,
      props.fixedWeeks,
      props.today,
      props.locale,
      props.direction,
    ],
    syncOwner
  );
  const retire = def.action('retireCalendar', (run) => {
    run.set(viewEpoch, run.get(viewEpoch) + 1);
    run.set(pendingNavigation, { kind: 'none' });
    run.set(pendingSelection, { kind: 'none' });
    run.set(activeView, false);
  });
  def.lifecycle.onUnmounted(retire);
  def.lifecycle.onBeforeDispose(retire);
  return {
    collectionCount,
    value,
    mode,
    selectedCount,
    rangeComplete,
    month,
    a11yLabel: label,
    disabled,
    direction,
    weekCount,
    registerSelectionCapture,
    onSelectionRequest,
    snapshot,
  };
}
