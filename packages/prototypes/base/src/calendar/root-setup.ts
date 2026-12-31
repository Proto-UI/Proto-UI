import {
  asAccessible,
  equals,
  list,
  text,
  type ActionContext,
  type Definition,
  type Option,
  type ReadContext,
} from '@proto.ui/core/authoring';
import { asRootLabel } from '../behaviors/root-label.proto';
import { CALENDAR_NAVIGATION_CONTEXT } from './authoring';
import { addMonths, dateAvailable, monthDays, ordinal, weekIndex } from './civil';
import {
  rangeAllowed,
  calendarRangeNights,
  calendarSelectionKey,
  valuesAllowed,
  validRange,
  validDates,
  type SelectionPolicy,
  normalizeCalendarRange,
  normalizeCalendarValues,
} from './selection';
import { CALENDAR_CONTEXT, CALENDAR_FAMILY, initial, type CalendarContext } from './shared';
import type {
  CalendarRange,
  CalendarSelectionCapture,
  CalendarSelectionMode,
  CalendarSelectionReason,
} from './types';

type SelectionRequest = {
  id: number;
  viewEpoch: number;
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
};

type CalendarCollectionItem = {
  value: string;
  disabled: boolean;
  index: number;
  total: number;
  first: boolean;
  last: boolean;
};

function availableInMonth(date: string, c: CalendarContext): boolean {
  return (
    text.sliceUtf16(date, 0, 7) === c.month && dateAvailable(date, c.min, c.max, c.unavailable)
  );
}

function firstAvailable(days: readonly string[], c: CalendarContext, index: number): string {
  if (index === days.length) return '';
  const date = list.atOr(days, index, '');
  return availableInMonth(date, c) ? date : firstAvailable(days, c, index + 1);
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
  const policy = (read: ReadContext): SelectionPolicy => {
    const maxSelected = read.get(props.maxSelected);
    const maxNights = read.get(props.maxNights);
    const unavailable = read.get(props.unavailable);
    return {
      minSelected: read.get(props.minSelected),
      maxSelected: maxSelected.kind === 'present' ? maxSelected.value : 9007199254740991,
      minNights: read.get(props.minNights),
      maxNights: maxNights.kind === 'present' ? maxNights.value : 9007199254740991,
      min: read.get(props.min),
      max: read.get(props.max),
      unavailable: unavailable.kind === 'present' ? unavailable.value : [],
    };
  };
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
  const pendingSelection = def.state.define<Option<SelectionRequest>>(
    '__authoring_pendingSelection',
    { initialize: () => ({ kind: 'none' }) }
  );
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
  const publish = (run: ActionContext, active = '') => {
    const old = run.get(snapshot);
    const p = policy(run);
    const start = run.get(props.weekStartsOn);
    const fixed = run.get(props.fixedWeeks);
    const today = run.get(props.today);
    const next: CalendarContext = {
      mode: run.get(props.mode),
      value: run.get(value),
      values: run.get(values),
      range: run.get(range),
      selectionRequestId: run.get(selectionId),
      selectionCommit: old.selectionCommit,
      month: run.get(month),
      previousMonth: text.sliceUtf16(addMonths(run.get(month) + '-01', -1), 0, 7),
      nextMonth: text.sliceUtf16(addMonths(run.get(month) + '-01', 1), 0, 7),
      min: p.min,
      max: p.max,
      unavailable: p.unavailable,
      disabled: run.get(disabledProp),
      readOnly: run.get(props.readOnly),
      weekStartsOn: weekIndex(start),
      fixedWeeks: fixed,
      weekCount: monthDays(run.get(month), start, fixed).length / 7,
      today: today === '' || ordinal(today) >= 0 ? today : old.today,
      locale: run.get(props.locale) === '' ? 'en-US' : run.get(props.locale),
      direction: run.get(props.direction),
      active: active === '' ? old.active : active,
      focusRequest: null,
    };
    const proposalState = run.get(pendingSelection);
    const key = calendarSelectionKey(next.mode, next.value, next.values, next.range);
    const eligible =
      proposalState.kind === 'some' &&
      !next.disabled &&
      !next.readOnly &&
      next.mode === proposalState.value.mode &&
      (next.mode === 'multiple'
        ? valuesAllowed(next.values, p, proposalState.value.allowMinimumProgress)
        : next.mode === 'range'
          ? rangeAllowed(next.range, p)
          : dateAvailable(next.value, next.min, next.max, next.unavailable));
    const accepted =
      proposalState.kind === 'some' && eligible && equals(key, proposalState.value.expected);
    const selectionCommit: CalendarContext['selectionCommit'] =
      proposalState.kind === 'some' && accepted && proposalState.value.proposalDelivered
        ? {
            id: proposalState.value.id,
            complete: proposalState.value.complete,
            reason: proposalState.value.reason,
          }
        : old.selectionCommit;
    if (
      proposalState.kind === 'some' &&
      (accepted
        ? proposalState.value.proposalDelivered
        : next.disabled ||
          next.readOnly ||
          next.mode !== proposalState.value.mode ||
          !equals(key, proposalState.value.previous))
    )
      run.set(pendingSelection, { kind: 'none' });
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
    const requested =
      navigation.kind === 'some' && acceptedNavigation ? navigation.value.date : next.active;
    if (
      navigation.kind === 'some' &&
      (acceptedNavigation || next.disabled || next.month !== navigation.value.fromMonth)
    )
      run.set(pendingNavigation, { kind: 'none' });
    const selectedDate =
      next.mode === 'multiple'
        ? list.atOr(next.values, 0, '')
        : next.mode === 'range'
          ? (next.range.from ?? '')
          : next.value;
    const current = availableInMonth(requested, next)
      ? requested
      : availableInMonth(selectedDate, next)
        ? selectedDate
        : firstAvailable(monthDays(next.month, next.weekStartsOn, next.fixedWeeks), next, 0);
    if (
      acceptedNavigation &&
      current !== '' &&
      run.anatomy.order.partsOf(CALENDAR_FAMILY, 'day').where('focused', true).length > 0
    ) {
      const id = run.get(focusRequestId) + 1;
      run.set(focusRequestId, id);
      run.set(snapshot, {
        ...next,
        selectionCommit,
        active: current,
        focusRequest: { id, date: current },
      });
    } else run.set(snapshot, { ...next, selectionCommit, active: current });
  };
  const changeMonth = (run: ActionContext, next: string, navigationDate: string) => {
    if (navigationDate !== '') {
      run.set(pendingNavigation, {
        kind: 'some',
        value: { month: next, date: navigationDate, fromMonth: run.get(month) },
      });
    } else run.set(pendingNavigation, { kind: 'none' });
    if (next === run.get(month)) {
      if (navigationDate !== '') publish(run);
      return;
    }
    if (run.get(props.month).kind === 'omitted') run.set(month, next);
    publish(run);
    run.emit(monthChange, { month: next });
  };
  const validMonth = (read: ReadContext, next: string) =>
    read.get(activeView) && !read.get(disabledProp) && ordinal(next + '-01') >= 0;
  def.expose.method(
    'requestMonth',
    def.action('requestMonth', (run, next: string) => {
      if (!validMonth(run, next)) return false;
      const changed = next !== run.get(month);
      changeMonth(run, next, '');
      return changed;
    }),
    { disposed: false }
  );
  def.expose.method(
    'navigate',
    def.action('navigate', (run, next: string, navigationDate: string) => {
      if (!validMonth(run, next)) return false;
      const c = run.get(snapshot);
      const validNavigation =
        navigationDate !== '' &&
        text.sliceUtf16(navigationDate, 0, 7) === next &&
        dateAvailable(navigationDate, c.min, c.max, c.unavailable);
      const changed = next !== run.get(month);
      changeMonth(run, next, validNavigation ? navigationDate : '');
      return changed || validNavigation;
    })
  );
  const prepareSelection = (
    run: ReadContext,
    nextValue: string,
    nextValues: string[],
    nextRange: CalendarRange,
    reason: CalendarSelectionReason,
    active = ''
  ): Option<SelectionRequest> => {
    if (!run.get(activeView)) return { kind: 'none' };
    const epoch = run.get(viewEpoch);
    const c = run.get(snapshot);
    const p = policy(run);
    const previous = calendarSelectionKey(c.mode, c.value, c.values, c.range);
    const expected = calendarSelectionKey(c.mode, nextValue, nextValues, nextRange);
    const allowMinimumProgress =
      c.mode === 'multiple' && active !== '' && nextValues.length === c.values.length + 1;
    if (c.disabled || c.readOnly || equals(expected, previous)) return { kind: 'none' };
    if (
      c.mode === 'multiple'
        ? !valuesAllowed(nextValues, p, allowMinimumProgress)
        : c.mode === 'range'
          ? !rangeAllowed(nextRange, p)
          : !dateAvailable(nextValue, c.min, c.max, c.unavailable)
    )
      return { kind: 'none' };
    return {
      kind: 'some',
      value: {
        id: run.get(selectionId) + 1,
        viewEpoch: epoch,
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
        active,
      },
    };
  };
  const currentRequest = (read: ReadContext, request: SelectionRequest) =>
    read.get(activeView) &&
    read.get(viewEpoch) === request.viewEpoch &&
    read.get(selectionId) + 1 === request.id;
  const commitRequest = (run: ActionContext, request: SelectionRequest) => {
    const c = run.get(snapshot);
    selectionObservers.dispatch(run, request.id);
    run.set(selectionId, request.id);
    run.set(pendingSelection, { kind: 'some', value: request });
    run.set(pendingNavigation, { kind: 'none' });
    run.set(snapshot, { ...c, selectionRequestId: request.id });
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
      publish(run, active);
      if (active !== '' && text.sliceUtf16(active, 0, 7) !== run.get(month))
        changeMonth(run, text.sliceUtf16(active, 0, 7), active);
      if (mode === 'multiple') run.emit(valuesChange, { values: list.copy(nextValues) });
      else if (mode === 'range') run.emit(rangeChange, { range: { ...nextRange } });
      else run.emit(valueChange, { value: nextValue });
    })
  );
  def.expose.method(
    'requestValues',
    def.action('requestValues', (run, next: readonly string[]) => {
      if (!run.get(activeView) || run.get(props.mode) !== 'multiple' || !validDates(next))
        return false;
      const prepared = prepareSelection(
        run,
        run.get(value),
        normalizeCalendarValues(next),
        run.get(range),
        'programmatic'
      );
      if (prepared.kind === 'none') return false;
      const request = prepared.value;
      selectionCaptures.dispatch(run, { id: request.id, viewEpoch: request.viewEpoch });
      if (!run.isCurrentView() || !currentRequest(run, request)) return false;
      commitRequest(run, request);
      return true;
    }),
    { disposed: false }
  );
  def.expose.method(
    'requestRange',
    def.action('requestRange', (run, next: CalendarRange) => {
      if (!run.get(activeView) || run.get(props.mode) !== 'range' || !validRange(next))
        return false;
      const prepared = prepareSelection(
        run,
        run.get(value),
        list.copy(run.get(values)),
        normalizeCalendarRange(next),
        'programmatic'
      );
      if (prepared.kind === 'none') return false;
      const request = prepared.value;
      selectionCaptures.dispatch(run, { id: request.id, viewEpoch: request.viewEpoch });
      if (!run.isCurrentView() || !currentRequest(run, request)) return false;
      commitRequest(run, request);
      return true;
    }),
    { disposed: false }
  );
  def.expose.method(
    'requestValue',
    def.action(
      'requestValue',
      (run, next: string, inputReason: CalendarSelectionReason = 'programmatic') => {
        if (!run.get(activeView) || ordinal(next) < 0) return false;
        const c = run.get(snapshot);
        if (!dateAvailable(next, c.min, c.max, c.unavailable)) return false;
        const reason =
          inputReason === 'pointer' || inputReason === 'keyboard' ? inputReason : 'programmatic';
        const nextValues =
          c.mode !== 'multiple'
            ? list.copy(c.values)
            : list.contains(c.values, next)
              ? list.without(c.values, next)
              : normalizeCalendarValues(list.append(c.values, next));
        const endpoints: CalendarRange = { from: c.range.from ?? '', to: next };
        const nextRange: CalendarRange =
          c.mode !== 'range'
            ? c.range
            : (c.range.from ?? '') === '' || (c.range.to ?? '') !== ''
              ? { from: next }
              : normalizeCalendarRange(endpoints);
        const prepared = prepareSelection(
          run,
          c.mode === 'single' ? next : c.value,
          nextValues,
          nextRange,
          reason,
          next
        );
        if (prepared.kind === 'none') return false;
        const request = prepared.value;
        selectionCaptures.dispatch(run, { id: request.id, viewEpoch: request.viewEpoch });
        if (!run.isCurrentView() || !currentRequest(run, request)) return false;
        commitRequest(run, request);
        return true;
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
    const owned = run.get(props.value);
    if (owned.kind === 'present') run.set(value, owned.value);
    else if (created) run.set(value, run.get(props.defaultValue));
    const ownedValues = run.get(props.values);
    if (ownedValues.kind === 'present' || created) {
      const nextValues =
        ownedValues.kind === 'present' ? ownedValues.value : run.get(props.defaultValues);
      if (validDates(nextValues)) run.set(values, normalizeCalendarValues(nextValues));
    }
    const ownedRange = run.get(props.range);
    const nextRange =
      ownedRange.kind === 'omitted' && created ? run.get(props.defaultRange) : ownedRange;
    if (nextRange.kind === 'present' && validRange(nextRange.value))
      run.set(range, normalizeCalendarRange(nextRange.value));
    const ownedMonth = run.get(props.month);
    if (created || ownedMonth.kind === 'present') {
      const selectionMode = run.get(props.mode);
      const selectedDate =
        selectionMode === 'multiple'
          ? list.atOr(run.get(values), 0, '')
          : selectionMode === 'range'
            ? (run.get(range).from ?? '')
            : run.get(value);
      const preferred = selectedDate !== '' ? selectedDate : run.get(props.today);
      const defaultMonth = run.get(props.defaultMonth);
      const candidate =
        ownedMonth.kind === 'present'
          ? ownedMonth.value
          : defaultMonth.kind === 'present'
            ? defaultMonth.value
            : text.sliceUtf16(preferred, 0, 7);
      run.set(month, ordinal(candidate + '-01') >= 0 ? candidate : '1970-01');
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
