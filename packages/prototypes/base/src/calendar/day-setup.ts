import { tw, type DefHandle, type RunHandle } from '@proto.ui/core';
import { asAccessible, asCollectionItem, asFocusable, asTrigger } from '@proto.ui/hooks';
import { callOwner } from '../collection-controls/shared';
import {
  addDays,
  addMonths,
  calendarDateLabel,
  dateAvailable,
  monthDays,
  parseDate,
} from './model';
import { calendarDaySelection } from './selection';
import { CALENDAR_CONTEXT, CALENDAR_FAMILY } from './shared';
import type { CalendarDayExposes, CalendarDayProps } from './types';

function scanAvailableDate(
  start: string,
  step: number,
  min: string,
  max: string,
  unavailable: readonly string[],
  limit: { min?: string; max?: string; maxAttempts?: number } = {}
): string {
  const lower = min && limit.min ? (min > limit.min ? min : limit.min) : min || limit.min || '';
  const upper = max && limit.max ? (max < limit.max ? max : limit.max) : max || limit.max || '';
  const maxAttempts = limit.maxAttempts ?? 366;
  let candidate = start;
  for (let attempts = 0; attempts < maxAttempts; attempts++) {
    if ((lower && candidate < lower && step < 0) || (upper && candidate > upper && step > 0))
      return '';
    if (
      (!lower || candidate >= lower) &&
      (!upper || candidate <= upper) &&
      dateAvailable(candidate, min, max, unavailable)
    )
      return candidate;
    const next = addDays(candidate, step);
    if (next === candidate) return '';
    candidate = next;
  }
  return (!lower || candidate >= lower) &&
    (!upper || candidate <= upper) &&
    dateAvailable(candidate, min, max, unavailable)
    ? candidate
    : '';
}

export function setupDay(def: DefHandle<CalendarDayProps, CalendarDayExposes>) {
  asCollectionItem().configure({
    family: CALENDAR_FAMILY,
    role: 'day',
    getMeta: () => ({ value: date.get(), disabled: disabled.get() }),
  });
  def.props.define({
    date: { type: 'string' },
    offset: { type: 'number' },
    disabled: { type: 'boolean' },
  });
  def.props.setDefaults({ date: '', offset: 0, disabled: false });
  const date = def.state.string('date', ''),
    selected = def.state.bool('selected', false),
    rangeStart = def.state.bool('rangeStart', false),
    rangeEnd = def.state.bool('rangeEnd', false),
    rangeMiddle = def.state.bool('rangeMiddle', false),
    rangePending = def.state.bool('rangePending', false),
    disabled = def.state.bool('disabled', false),
    outside = def.state.bool('outside', false),
    hidden = def.state.bool('hidden', false),
    today = def.state.bool('today', false),
    hovered = def.state.bool('hovered', false),
    pressed = def.state.bool('pressed', false),
    dateLabel = def.state.string('dateLabel', ''),
    current = def.state.string('current', 'false');
  const focus = asFocusable<CalendarDayProps>();
  focus.configure({ disabled: false, navParticipation: 'none' });
  asTrigger();
  const a11y = asAccessible();
  a11y.role('gridcell');
  a11y.name(dateLabel);
  a11y.state('current', current);
  a11y.state('selected', selected);
  a11y.action('activate');
  a11y.state('hidden', hidden);
  def.rule({
    when: (w) => w.state(hidden).eq(true),
    intent: (i) => i.feedback.style.use(tw('hidden')),
  });
  a11y.state('disabled', disabled);
  for (const [name, state] of Object.entries({
    date,
    selected,
    rangeStart,
    rangeEnd,
    rangeMiddle,
    rangePending,
    disabled,
    outside,
    hidden,
    today,
    hovered,
    pressed,
    focused: focus.focused,
    focusVisible: focus.focusVisible,
  }))
    def.expose.state(name as keyof CalendarDayExposes, state);
  def.expose.method('focusSelf', (options) => {
    if (!disabled.get()) focus.focusSelf(options);
  });
  const readCalendarContext = (run: RunHandle<CalendarDayProps>) => {
    try {
      return run.context.read(CALENDAR_CONTEXT);
    } catch (error) {
      if ((error as { code?: string })?.code === 'CONTEXT_DISCONNECTED') return null;
      throw error;
    }
  };
  let mounted = false;
  let handledFocusRequest = 0;
  const sync = (run: RunHandle<CalendarDayProps>) => {
    const c = readCalendarContext(run),
      p = run.props.get();
    if (!c) {
      date.set('', 'calendar day disconnected');
      hidden.set(true, 'calendar day disconnected');
      selected.set(false, 'calendar day disconnected');
      rangeStart.set(false, 'calendar day disconnected');
      rangeEnd.set(false, 'calendar day disconnected');
      rangeMiddle.set(false, 'calendar day disconnected');
      rangePending.set(false, 'calendar day disconnected');
      outside.set(false, 'calendar day disconnected');
      today.set(false, 'calendar day disconnected');
      current.set('false', 'calendar day disconnected');
      dateLabel.set('', 'calendar day disconnected');
      disabled.set(true, 'calendar day disconnected');
      hovered.set(false, 'calendar day disconnected');
      pressed.set(false, 'calendar day disconnected');
      focus.setDisabled(true);
      focus.setNavParticipation('none');
      return;
    }
    const next =
      p.date || monthDays(c.month, c.weekStartsOn, c.fixedWeeks)[Math.trunc(p.offset ?? 0)] || '';
    const changed = next !== date.get();
    date.set(next, 'calendar day date');
    hidden.set(!next, 'calendar unused capacity');
    const selection = calendarDaySelection(next, c.mode, c.value, c.values, c.range);
    selected.set(selection.selected, 'calendar selected date');
    rangeStart.set(selection.rangeStart, 'calendar range start');
    rangeEnd.set(selection.rangeEnd, 'calendar range end');
    rangeMiddle.set(selection.rangeMiddle, 'calendar range middle');
    rangePending.set(selection.rangePending, 'calendar incomplete range');
    outside.set(next.slice(0, 7) !== c.month, 'calendar outside month');
    today.set(!!next && next === c.today, 'calendar current date');
    current.set(today.get() ? 'date' : 'false', 'calendar current date semantics');
    dateLabel.set(calendarDateLabel(next, c.locale), 'calendar localized date name');
    disabled.set(
      c.disabled || !!p.disabled || !dateAvailable(next, c.min, c.max, c.unavailable),
      'calendar unavailable date'
    );
    if (changed || disabled.get()) {
      hovered.set(false, 'calendar day interaction reset');
      pressed.set(false, 'calendar day interaction reset');
    }
    focus.setDisabled(disabled.get());
    focus.setNavParticipation(!disabled.get() && next === c.active ? 'auto' : 'none');
    if (mounted && changed) run.update();
    if (
      mounted &&
      !disabled.get() &&
      c.active === next &&
      c.focusRequest?.date === next &&
      c.focusRequest.id !== handledFocusRequest
    ) {
      handledFocusRequest = c.focusRequest.id;
      focus.focusSelf({ reason: 'keyboard' });
    }
  };
  def.context.subscribe(CALENDAR_CONTEXT, sync);
  def.lifecycle.onCreated(sync);
  def.lifecycle.onMounted((run) => {
    mounted = true;
    sync(run);
    run.update();
  });
  def.lifecycle.onUpdated(sync);
  def.props.watchAll(sync);
  const clearInteraction = () => {
    hovered.set(false, 'calendar day interaction end');
    pressed.set(false, 'calendar day interaction end');
  };
  def.lifecycle.onUnmounted(() => {
    mounted = false;
    clearInteraction();
  });
  def.event.on('pointer.enter', () => {
    if (!disabled.get()) hovered.set(true, 'calendar day hover');
  });
  def.event.on('pointer.down', () => {
    if (!disabled.get()) pressed.set(true, 'calendar day press');
  });
  def.event.on('pointer.up', () => pressed.set(false, 'calendar day release'));
  def.event.on('pointer.leave', clearInteraction);
  def.event.on('pointer.cancel', clearInteraction);
  def.event.on('press.cancel', clearInteraction);
  def.event.on('press.commit', (run, event) => {
    pressed.set(false, 'calendar day commit');
    if (!disabled.get())
      callOwner(
        run,
        CALENDAR_FAMILY,
        'requestValue',
        date.get(),
        event.key ? 'keyboard' : 'pointer'
      );
  });
  def.event.on('key.down', (run, event) => {
    if (!focus.focused.get() || disabled.get() || event.ctrlKey || event.metaKey || event.altKey)
      return;
    if (event.key === ' ') {
      event.control.requestDefaultActionPrevention({
        reason: 'calendar.space-selection',
        source: 'base-calendar-day',
      });
      return;
    }
    const c = readCalendarContext(run);
    if (!c) return;
    const currentDate = date.get();
    const current = parseDate(currentDate);
    if (!current) return;
    const min = parseDate(c.min) ? c.min : '';
    const max = parseDate(c.max) ? c.max : '';
    const clampDate = (value: string) => {
      let clamped = value;
      if (min && clamped < min) clamped = min;
      if (max && clamped > max) clamped = max;
      return clamped;
    };
    let target = '';
    if (
      event.key === 'ArrowLeft' ||
      event.key === 'ArrowRight' ||
      event.key === 'ArrowUp' ||
      event.key === 'ArrowDown'
    ) {
      const step =
        event.key === 'ArrowLeft'
          ? c.direction === 'rtl'
            ? 1
            : -1
          : event.key === 'ArrowRight'
            ? c.direction === 'rtl'
              ? -1
              : 1
            : event.key === 'ArrowUp'
              ? -7
              : 7;
      const start = addDays(currentDate, step);
      if (start !== currentDate) target = scanAvailableDate(start, step, min, max, c.unavailable);
    } else if (event.key === 'Home' || event.key === 'End') {
      const weekOffset = (current.getUTCDay() - c.weekStartsOn + 7) % 7;
      const weekStart = addDays(currentDate, -weekOffset);
      const weekEnd = addDays(weekStart, 6);
      const isHome = event.key === 'Home';
      const start = clampDate(isHome ? weekStart : weekEnd);
      target = scanAvailableDate(start, isHome ? 1 : -1, min, max, c.unavailable, {
        min: weekStart,
        max: weekEnd,
        maxAttempts: 7,
      });
    } else if (event.key === 'PageUp' || event.key === 'PageDown') {
      const monthDelta =
        event.key === 'PageUp' ? (event.shiftKey ? -12 : -1) : event.shiftKey ? 12 : 1;
      const direction = monthDelta < 0 ? -1 : 1;
      const clamped = clampDate(addMonths(currentDate, monthDelta));
      target = scanAvailableDate(clamped, direction, min, max, c.unavailable);
      if (!target) {
        const inward = addDays(clamped, -direction);
        if (inward !== clamped)
          target = scanAvailableDate(
            inward,
            -direction,
            min,
            max,
            c.unavailable,
            direction < 0 ? { max: currentDate } : { min: currentDate }
          );
      }
    }
    if (!target) return;
    event.control.requestDefaultActionPrevention({
      reason: 'calendar.date-navigation',
      source: 'base-calendar-day',
    });
    callOwner(run, CALENDAR_FAMILY, 'requestMonth', target.slice(0, 7), target);
  });
  return () => (date.get() ? [String(Number(date.get().slice(-2)))] : null);
}
