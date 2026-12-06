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
  let mounted = false;
  let handledFocusRequest = 0;
  const sync = (run: RunHandle<CalendarDayProps>) => {
    const c = run.context.read(CALENDAR_CONTEXT),
      p = run.props.get();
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
    const c = run.context.read(CALENDAR_CONTEXT);
    const current = parseDate(date.get());
    if (!current) return;
    let target = '';
    if (event.key === 'ArrowLeft') target = addDays(date.get(), c.direction === 'rtl' ? 1 : -1);
    if (event.key === 'ArrowRight') target = addDays(date.get(), c.direction === 'rtl' ? -1 : 1);
    if (event.key === 'ArrowUp') target = addDays(date.get(), -7);
    if (event.key === 'ArrowDown') target = addDays(date.get(), 7);
    if (event.key === 'Home')
      target = addDays(date.get(), -(current.getUTCDay() - c.weekStartsOn + 7) % 7);
    if (event.key === 'End')
      target = addDays(date.get(), 6 - ((current.getUTCDay() - c.weekStartsOn + 7) % 7));
    if (event.key === 'PageUp') target = addMonths(date.get(), event.shiftKey ? -12 : -1);
    if (event.key === 'PageDown') target = addMonths(date.get(), event.shiftKey ? 12 : 1);
    if (!target) return;
    const direction = target < date.get() ? -1 : 1;
    const stride = event.key === 'ArrowUp' || event.key === 'ArrowDown' ? 7 : 1;
    for (
      let attempts = 0;
      !dateAvailable(target, c.min, c.max, c.unavailable) && attempts < 366;
      attempts++
    ) {
      if ((c.min && target < c.min && direction < 0) || (c.max && target > c.max && direction > 0))
        return;
      target = addDays(target, direction * stride);
    }
    if (!dateAvailable(target, c.min, c.max, c.unavailable)) return;
    event.control.requestDefaultActionPrevention({
      reason: 'calendar.date-navigation',
      source: 'base-calendar-day',
    });
    callOwner(run, CALENDAR_FAMILY, 'requestMonth', target.slice(0, 7), target);
  });
  return () => (date.get() ? [String(Number(date.get().slice(-2)))] : null);
}
