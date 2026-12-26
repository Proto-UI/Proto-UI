import { tw, type DefHandle, type RunHandle } from '@proto.ui/core';
import { asAccessible } from '@proto.ui/hooks';
import { calendarDateLabel, calendarWeekdayInfo as weekdayInfo } from './model';
import { CALENDAR_CONTEXT, CALENDAR_FAMILY } from './shared';
import type {
  CalendarCaptionExposes,
  CalendarCaptionProps,
  CalendarGridExposes,
  CalendarGridProps,
  CalendarHeadingExposes,
  CalendarHeadingProps,
  CalendarRowExposes,
  CalendarRowProps,
  CalendarWeekdayExposes,
  CalendarWeekdayProps,
  CalendarWeekdaysExposes,
  CalendarWeekdaysProps,
} from './types';

function readCalendarContext(run: RunHandle<any>) {
  try {
    return run.context.read(CALENDAR_CONTEXT);
  } catch (error) {
    if ((error as { code?: string })?.code === 'CONTEXT_DISCONNECTED') return null;
    throw error;
  }
}

export function setupGrid(def: DefHandle<CalendarGridProps, CalendarGridExposes>) {
  def.anatomy.claim(CALENDAR_FAMILY, { role: 'grid' });
  const multiselectable = def.state.bool('multiselectable', false);
  const a11y = asAccessible();
  a11y.role('grid');
  a11y.state('multiSelectable', multiselectable);
  const sync = (run: RunHandle<CalendarGridProps>) => {
    const c = readCalendarContext(run);
    multiselectable.set(!!c && c.mode !== 'single', 'calendar grid selection mode');
  };
  def.context.subscribe(CALENDAR_CONTEXT, sync);
  def.lifecycle.onCreated(sync);
  def.lifecycle.onMounted(sync);
  def.lifecycle.onUpdated(sync);
}

export function setupRow(def: DefHandle<CalendarRowProps, CalendarRowExposes>) {
  def.anatomy.claim(CALENDAR_FAMILY, { role: 'row' });
  def.props.define({
    index: { type: 'number', validator: (value) => Number.isSafeInteger(value) && value >= 0 },
  });
  const hidden = def.state.bool('hidden', false);
  def.expose.state('hidden', hidden);
  const a = asAccessible();
  a.role('row');
  a.state('hidden', hidden);
  def.rule({
    when: (w) => w.state(hidden).eq(true),
    intent: (i) => i.feedback.style.use(tw('hidden')),
  });
  const sync = (run: RunHandle<CalendarRowProps>) => {
    const c = readCalendarContext(run);
    const index = run.props.get().index;
    hidden.set(!c || (index !== undefined && index >= c.weekCount), 'calendar unused row capacity');
  };
  def.context.subscribe(CALENDAR_CONTEXT, sync);
  def.lifecycle.onCreated(sync);
  def.lifecycle.onMounted(sync);
  def.lifecycle.onUpdated(sync);
  def.props.watchAll(sync);
}

export function setupHeading(def: DefHandle<CalendarHeadingProps, CalendarHeadingExposes>) {
  def.anatomy.claim(CALENDAR_FAMILY, { role: 'heading' });
  const value = def.state.string('month', ''),
    display = def.state.string('displayValue', '');
  def.expose.state('month', value);
  def.expose.state('displayValue', display);
  let mounted = false;
  const sync = (run: RunHandle<any>) => {
    const c = readCalendarContext(run);
    if (!c) return;
    const next = c.month;
    const text = calendarDateLabel(`${next}-01`, c.locale, { month: 'long', year: 'numeric' });
    if (next === value.get() && text === display.get()) return;
    value.set(next, 'calendar heading');
    display.set(text, 'calendar heading text');
    if (mounted) run.update();
  };
  def.context.subscribe(CALENDAR_CONTEXT, sync);
  def.lifecycle.onCreated(sync);
  def.lifecycle.onMounted((run) => {
    mounted = true;
    sync(run);
    run.update();
  });
  def.lifecycle.onUpdated(sync);
  def.lifecycle.onUnmounted(() => {
    mounted = false;
  });
  return () => [display.get()];
}

export function setupCaption(def: DefHandle<CalendarCaptionProps, CalendarCaptionExposes>) {
  def.anatomy.claim(CALENDAR_FAMILY, { role: 'caption' });
  def.props.define({ a11yLabel: { type: 'string' } });
  def.props.setDefaults({ a11yLabel: 'Calendar navigation' });
  const label = def.state.string('a11yLabel', 'Calendar navigation');
  const a = asAccessible();
  a.role('group');
  a.name(label);
  const sync = (run: RunHandle<CalendarCaptionProps>) =>
    label.set(run.props.get().a11yLabel ?? 'Calendar navigation', 'calendar caption name');
  def.lifecycle.onCreated(sync);
  def.props.watchAll(sync);
}

export function setupWeekdays(def: DefHandle<CalendarWeekdaysProps, CalendarWeekdaysExposes>) {
  def.anatomy.claim(CALENDAR_FAMILY, { role: 'weekdays' });
  asAccessible().role('row');
}

export function setupWeekday(def: DefHandle<CalendarWeekdayProps, CalendarWeekdayExposes>) {
  def.anatomy.claim(CALENDAR_FAMILY, { role: 'weekday' });
  def.props.define({ offset: { type: 'number' } });
  def.props.setDefaults({ offset: 0 });
  const weekday = def.state.numberDiscrete('weekday', 0),
    label = def.state.string('label', ''),
    description = def.state.string('description', '');
  def.expose.state('weekday', weekday);
  def.expose.state('label', label);
  const a = asAccessible();
  a.role('columnheader');
  a.name(description);
  let mounted = false;
  const sync = (run: RunHandle<CalendarWeekdayProps>) => {
    const c = readCalendarContext(run);
    if (!c) return;
    const next = weekdayInfo(run.props.get().offset ?? 0, c.weekStartsOn, c.locale);
    const changed = next.label !== label.get();
    weekday.set(next.weekday, 'calendar weekday');
    label.set(next.label, 'calendar weekday label');
    description.set(next.description, 'calendar weekday description');
    if (mounted && changed) run.update();
  };
  def.context.subscribe(CALENDAR_CONTEXT, sync);
  def.props.watchAll(sync);
  def.lifecycle.onCreated(sync);
  def.lifecycle.onMounted((run) => {
    mounted = true;
    sync(run);
    run.update();
  });
  def.lifecycle.onUpdated(sync);
  def.lifecycle.onUnmounted(() => {
    mounted = false;
  });
  return () => [label.get()];
}
