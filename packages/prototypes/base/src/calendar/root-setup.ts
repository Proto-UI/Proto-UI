import type { DefHandle, RunHandle } from '@proto.ui/core';
import { asAccessible, asCollection } from '@proto.ui/hooks';
import { readPartState } from '../collection-controls/shared';
import { addMonths, dateAvailable, monthDays, parseDate } from './model';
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
  CalendarRootExposes,
  CalendarRootProps,
  CalendarSelectionCapture,
  CalendarSelectionMode,
  CalendarSelectionReason,
} from './types';

export function setupRoot(def: DefHandle<CalendarRootProps, CalendarRootExposes>) {
  def.anatomy.claim(CALENDAR_FAMILY, { role: 'root' });
  asCollection().configure({ family: CALENDAR_FAMILY, itemRole: 'day' });
  def.props.define({
    mode: { type: 'enum', options: ['single', 'multiple', 'range'] },
    value: { type: 'string' },
    defaultValue: { type: 'string' },
    values: { type: 'object', validator: isCalendarValues },
    defaultValues: { type: 'object', validator: isCalendarValues },
    range: { type: 'object', validator: isCalendarRange },
    defaultRange: { type: 'object', validator: isCalendarRange },
    minSelected: { type: 'number', validator: (n) => Number.isSafeInteger(n) && n >= 0 },
    maxSelected: { type: 'number', validator: (n) => Number.isSafeInteger(n) && n >= 0 },
    minNights: { type: 'number', validator: (n) => Number.isSafeInteger(n) && n >= 0 },
    maxNights: { type: 'number', validator: (n) => Number.isSafeInteger(n) && n >= 0 },
    month: { type: 'string' },
    defaultMonth: { type: 'string' },
    min: { type: 'string' },
    max: { type: 'string' },
    unavailable: {
      type: 'object',
      validator: (value) => Array.isArray(value) && value.every((date) => typeof date === 'string'),
    },
    disabled: { type: 'boolean' },
    readOnly: { type: 'boolean' },
    weekStartsOn: { type: 'number' },
    fixedWeeks: { type: 'boolean' },
    a11yLabel: { type: 'string' },
    today: { type: 'string', validator: (value) => value === '' || !!parseDate(value) },
    locale: { type: 'string' },
    direction: { type: 'enum', options: ['ltr', 'rtl'] },
  });
  def.props.setDefaults({
    mode: 'single',
    defaultValue: '',
    defaultValues: [],
    defaultRange: {},
    minSelected: 0,
    minNights: 0,
    min: '',
    max: '',
    unavailable: [],
    disabled: false,
    readOnly: false,
    weekStartsOn: 0,
    fixedWeeks: false,
    a11yLabel: 'Calendar',
    today: '',
    locale: 'en-US',
    direction: 'ltr',
  });
  const value = def.state.string('value', ''),
    mode = def.state.string('mode', 'single'),
    selectedCount = def.state.numberDiscrete('selectedCount', 0),
    rangeComplete = def.state.bool('rangeComplete', false),
    month = def.state.string('month', '1970-01'),
    label = def.state.string('a11yLabel', 'Calendar'),
    disabled = def.state.bool('disabled', false),
    direction = def.state.string('direction', 'ltr'),
    weekCount = def.state.numberDiscrete('weekCount', 5);
  const a11y = asAccessible();
  a11y.role('group');
  a11y.name(label);
  def.context.provide(CALENDAR_CONTEXT, initial);
  def.context.subscribe(CALENDAR_CONTEXT);
  def.expose.state('value', value);
  def.expose.state('mode', mode);
  def.expose.state('selectedCount', selectedCount);
  def.expose.state('rangeComplete', rangeComplete);
  def.expose.state('month', month);
  def.expose.state('disabled', disabled);
  def.expose.state('direction', direction);
  def.expose.state('weekCount', weekCount);
  def.expose.event('valueChange', { payload: 'json' });
  def.expose.event('valuesChange', { payload: 'json' });
  def.expose.event('rangeChange', { payload: 'json' });
  def.expose.event('monthChange', { payload: 'json' });
  let owner: RunHandle<CalendarRootProps> | null = null;
  let viewEpoch = 0;
  let pendingNavigation: { month: string; date: string; fromMonth: string } | null = null;
  let focusRequestId = 0;
  let values: string[] = [];
  let range: CalendarRange = {};
  let selectionId = 0;
  const selectionCaptures = new Set<CalendarSelectionCapture>();
  def.expose.method('registerSelectionCapture', (capture: CalendarSelectionCapture) => {
    if (typeof capture !== 'function') return false;
    if (selectionCaptures.has(capture)) return true;
    // This owned cleanup also enforces the setup-only registration boundary.
    def.lifecycle.onBeforeDispose(() => selectionCaptures.delete(capture));
    selectionCaptures.add(capture);
    return true;
  });
  let publicationId = 0;
  let pendingSelection: {
    id: number;
    mode: CalendarSelectionMode;
    expected: string;
    previous: string;
    complete: boolean;
    reason: CalendarSelectionReason;
    allowMinimumProgress: boolean;
    proposalDelivered: boolean;
  } | null = null;
  def.expose.method('getValues', () => [...values]);
  def.expose.method('getRange', () => ({ ...range }));
  const publish = (run: RunHandle<CalendarRootProps>, active?: string) => {
    const epoch = viewEpoch;
    const publication = ++publicationId;
    const p = run.props.get(),
      old = run.context.read(CALENDAR_CONTEXT);
    const next: CalendarContext = {
      mode: p.mode ?? 'single',
      value: value.get(),
      values: [...values],
      range: { ...range },
      selectionRequestId: selectionId,
      selectionCommit: old.selectionCommit,
      month: month.get(),
      previousMonth: addMonths(`${month.get()}-01`, -1).slice(0, 7),
      nextMonth: addMonths(`${month.get()}-01`, 1).slice(0, 7),
      min: p.min ?? '',
      max: p.max ?? '',
      unavailable: [...(p.unavailable ?? [])],
      disabled: !!p.disabled,
      readOnly: !!p.readOnly,
      weekStartsOn: Number.isFinite(p.weekStartsOn)
        ? ((Math.trunc(p.weekStartsOn!) % 7) + 7) % 7
        : 0,
      fixedWeeks: !!p.fixedWeeks,
      weekCount: monthDays(month.get(), p.weekStartsOn, !!p.fixedWeeks).length / 7,
      today: p.today ?? '',
      locale: p.locale || 'en-US',
      direction: p.direction ?? 'ltr',
      active: active ?? old.active,
      focusRequest: null,
    };
    const pending = pendingSelection;
    let completedSelection = false;
    if (pending) {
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
      if (eligible && key === pending.expected) {
        // Canonical facts may update inside a proposal callback, but completion
        // belongs to the still-current request after that callback returns.
        if (pending.proposalDelivered) {
          next.selectionCommit = {
            id: pending.id,
            complete: pending.complete,
            reason: pending.reason,
          };
          completedSelection = true;
        }
      } else if (
        next.disabled ||
        next.readOnly ||
        next.mode !== pending.mode ||
        key !== pending.previous
      ) {
        pendingSelection = null;
      }
    }
    mode.set(next.mode, 'calendar selection mode');
    if (owner !== run || viewEpoch !== epoch || publication !== publicationId) return;
    selectedCount.set(
      next.mode === 'multiple'
        ? next.values.length
        : next.mode === 'range'
          ? next.range.to
            ? calendarRangeNights(next.range) + 1
            : next.range.from
              ? 1
              : 0
          : next.value
            ? 1
            : 0,
      'calendar selected count'
    );
    if (owner !== run || viewEpoch !== epoch || publication !== publicationId) return;
    rangeComplete.set(
      next.mode === 'range' && !!next.range.from && !!next.range.to,
      'calendar range completeness'
    );
    if (owner !== run || viewEpoch !== epoch || publication !== publicationId) return;
    weekCount.set(next.weekCount, 'calendar visible week count');
    if (owner !== run || viewEpoch !== epoch || publication !== publicationId) return;
    const navigation = pendingNavigation;
    const acceptedNavigation = navigation?.month === next.month && !next.disabled;
    if (acceptedNavigation) next.active = navigation!.date;
    if (navigation && (acceptedNavigation || next.disabled || next.month !== navigation.fromMonth))
      pendingNavigation = null;
    const selectedDate =
      next.mode === 'multiple'
        ? (next.values[0] ?? '')
        : next.mode === 'range'
          ? (next.range.from ?? '')
          : next.value;
    if (
      !next.active ||
      next.active.slice(0, 7) !== next.month ||
      !dateAvailable(next.active, next.min, next.max, next.unavailable)
    )
      next.active =
        selectedDate.slice(0, 7) === next.month &&
        dateAvailable(selectedDate, next.min, next.max, next.unavailable)
          ? selectedDate
          : (monthDays(next.month, next.weekStartsOn, next.fixedWeeks).find(
              (date) =>
                date.slice(0, 7) === next.month &&
                dateAvailable(date, next.min, next.max, next.unavailable)
            ) ?? '');
    if (
      acceptedNavigation &&
      next.active &&
      run.anatomy
        .partsOf(CALENDAR_FAMILY, 'day')
        .some((part) => readPartState(part, 'focused') === true)
    )
      next.focusRequest = { id: ++focusRequestId, date: next.active };
    // State observers may synchronously publish a newer owner snapshot above.
    // Consume acceptance only once this publication still owns the context write.
    if (completedSelection && pendingSelection === pending) pendingSelection = null;
    if (JSON.stringify(old) !== JSON.stringify(next)) run.context.update(CALENDAR_CONTEXT, next);
  };
  const requestMonth = (next: string, navigationDate?: string) => {
    if (!owner || owner.props.get().disabled || !parseDate(`${next}-01`)) return false;
    const current = owner,
      epoch = viewEpoch;
    const c = owner.context.read(CALENDAR_CONTEXT);
    const validNavigation =
      navigationDate &&
      navigationDate.slice(0, 7) === next &&
      dateAvailable(navigationDate, c.min, c.max, c.unavailable);
    pendingNavigation = validNavigation
      ? { month: next, date: navigationDate, fromMonth: month.get() }
      : null;
    if (next === month.get()) {
      if (validNavigation) publish(owner);
      return !!validNavigation;
    }
    if (!owner.props.isProvided('month')) month.set(next, 'calendar month request');
    if (owner !== current || viewEpoch !== epoch) return true;
    publish(owner);
    if (owner !== current || viewEpoch !== epoch) return true;
    owner.expose.emit('monthChange', { month: next });
    return true;
  };
  def.expose.method('requestMonth', requestMonth);
  const requestSelection = (
    nextValue: string,
    nextValues: string[],
    nextRange: CalendarRange,
    reason: CalendarSelectionReason,
    active?: string
  ) => {
    if (!owner) return false;
    const current = owner,
      epoch = viewEpoch;
    const c = current.context.read(CALENDAR_CONTEXT);
    const p = current.props.get();
    const previous = calendarSelectionKey(c.mode, c.value, c.values, c.range);
    const expected = calendarSelectionKey(c.mode, nextValue, nextValues, nextRange);
    const allowMinimumProgress =
      c.mode === 'multiple' && active !== undefined && nextValues.length === c.values.length + 1;
    if (c.disabled || c.readOnly || expected === previous) return false;
    if (
      c.mode === 'multiple'
        ? !calendarValuesAvailable(nextValues, p, allowMinimumProgress)
        : c.mode === 'range'
          ? !calendarRangeAvailable(nextRange, p)
          : !dateAvailable(nextValue, c.min, c.max, c.unavailable)
    )
      return false;
    const id = ++selectionId;
    pendingSelection = {
      id,
      mode: c.mode,
      previous,
      expected,
      complete: c.mode === 'single' || (c.mode === 'range' && !!nextRange.from && !!nextRange.to),
      reason,
      allowMinimumProgress,
      proposalDelivered: false,
    };
    pendingNavigation = null;
    const capture = Object.freeze({
      id,
      viewEpoch: epoch,
      context: Object.freeze({ read: current.context.read }),
    });
    try {
      for (const record of selectionCaptures) {
        record(capture);
        if (
          owner !== current ||
          viewEpoch !== epoch ||
          selectionId !== id ||
          pendingSelection?.id !== id
        )
          return true;
      }
    } catch (error) {
      if (pendingSelection?.id === id) pendingSelection = null;
      throw error;
    }
    // The capture already recorded causality. This ordinary Context transition
    // may drain after other channels and is not used to infer a request's start.
    current.context.update(CALENDAR_CONTEXT, { ...c, selectionRequestId: id });
    if (
      owner !== current ||
      viewEpoch !== epoch ||
      selectionId !== id ||
      pendingSelection?.id !== id
    )
      return true;
    if (c.mode === 'multiple') {
      if (!current.props.isProvided('values')) values = [...nextValues];
    } else if (c.mode === 'range') {
      if (!current.props.isProvided('range')) range = { ...nextRange };
    } else if (!current.props.isProvided('value')) value.set(nextValue, 'calendar date request');
    if (owner !== current || viewEpoch !== epoch || selectionId !== id) return true;
    publish(current, active);
    if (owner !== current || viewEpoch !== epoch || selectionId !== id) return true;
    if (active && active.slice(0, 7) !== month.get()) requestMonth(active.slice(0, 7), active);
    if (owner !== current || viewEpoch !== epoch || selectionId !== id) return true;
    if (c.mode === 'multiple') current.expose.emit('valuesChange', { values: [...nextValues] });
    else if (c.mode === 'range') current.expose.emit('rangeChange', { range: { ...nextRange } });
    else current.expose.emit('valueChange', { value: nextValue });
    if (owner !== current || viewEpoch !== epoch || selectionId !== id) return true;
    if (pendingSelection?.id === id) {
      pendingSelection.proposalDelivered = true;
      publish(current);
    }
    return true;
  };
  def.expose.method('requestValues', (next: readonly string[]) => {
    if (!owner || owner.props.get().mode !== 'multiple' || !isCalendarValues(next)) return false;
    return requestSelection(value.get(), normalizeCalendarValues(next), range, 'programmatic');
  });
  def.expose.method('requestRange', (next: CalendarRange) => {
    if (!owner || owner.props.get().mode !== 'range' || !isCalendarRange(next)) return false;
    return requestSelection(value.get(), values, normalizeCalendarRange(next), 'programmatic');
  });
  def.expose.method(
    'requestValue',
    (next: string, inputReason: CalendarSelectionReason = 'programmatic') => {
      if (!owner || typeof next !== 'string' || !parseDate(next)) return false;
      const c = owner.context.read(CALENDAR_CONTEXT);
      if (!dateAvailable(next, c.min, c.max, c.unavailable)) return false;
      const reason =
        inputReason === 'pointer' || inputReason === 'keyboard' ? inputReason : 'programmatic';
      if (c.mode === 'multiple') {
        const nextValues = c.values.includes(next)
          ? c.values.filter((date) => date !== next)
          : normalizeCalendarValues([...c.values, next]);
        return requestSelection(c.value, nextValues, c.range, reason, next);
      }
      if (c.mode === 'range') {
        const nextRange =
          !c.range.from || c.range.to
            ? { from: next }
            : normalizeCalendarRange({ from: c.range.from, to: next });
        return requestSelection(c.value, [...c.values], nextRange, reason, next);
      }
      return requestSelection(next, [...c.values], c.range, reason, next);
    }
  );
  let syncRevision = 0;
  const sync = (run: RunHandle<CalendarRootProps>, created = false) => {
    owner = run;
    const revision = ++syncRevision,
      epoch = viewEpoch;
    const isCurrent = () => owner === run && viewEpoch === epoch && syncRevision === revision;
    const p = run.props.get();
    if (created || run.props.isProvided('value'))
      value.set(
        (run.props.isProvided('value') ? p.value : p.defaultValue) ?? '',
        'calendar owner value'
      );
    // A public State observer may synchronously replace Props or retire this
    // view. The old snapshot must not overwrite that owner's selection/policy.
    if (!isCurrent()) return;
    if (created || run.props.isProvided('values'))
      values = normalizeCalendarValues(
        (run.props.isProvided('values') ? p.values : p.defaultValues) ?? []
      );
    if (created || run.props.isProvided('range'))
      range = normalizeCalendarRange(
        (run.props.isProvided('range') ? p.range : p.defaultRange) ?? {}
      );
    if (created || run.props.isProvided('month')) {
      const selectedDate =
        p.mode === 'multiple'
          ? (values[0] ?? '')
          : p.mode === 'range'
            ? (range.from ?? '')
            : value.get();
      const candidate =
        (run.props.isProvided('month') ? p.month : p.defaultMonth) ??
        (selectedDate.slice(0, 7) || p.today?.slice(0, 7) || '1970-01');
      month.set(parseDate(`${candidate}-01`) ? candidate : '1970-01', 'calendar owner month');
    }
    if (!isCurrent()) return;
    label.set(p.a11yLabel ?? 'Calendar', 'calendar accessible name');
    if (!isCurrent()) return;
    disabled.set(!!p.disabled, 'calendar disabled');
    if (!isCurrent()) return;
    direction.set(p.direction ?? 'ltr', 'calendar direction');
    if (!isCurrent()) return;
    publish(run);
  };
  def.lifecycle.onCreated((run) => sync(run, true));
  def.lifecycle.onMounted((run) => sync(run));
  def.props.watchAll((run) => sync(run));
  def.lifecycle.onUnmounted(() => {
    viewEpoch++;
    pendingNavigation = null;
    pendingSelection = null;
    owner = null;
  });
  def.lifecycle.onBeforeDispose(() => {
    pendingSelection = null;
    owner = null;
  });
}
