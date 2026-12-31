import { asAccessible, tw, type Definition } from '@proto.ui/core/authoring';
import { calendarDateLabel, calendarWeekdayInfo } from './labels';
import { CALENDAR_CONTEXT, CALENDAR_FAMILY } from './shared';

export function setupGrid(def: Definition) {
  def.anatomy.claim(CALENDAR_FAMILY, { role: 'grid' });
  const context = def.context.consumeOptional(CALENDAR_CONTEXT);
  const multiselectable = def.derive('multiselectable', (read) => {
    const c = read.get(context);
    return c.kind === 'some' && c.value.mode !== 'single';
  });
  const a11y = asAccessible();
  a11y.role('grid');
  a11y.state('multiSelectable', multiselectable);
  return {};
}

export function setupRow(def: Definition) {
  def.anatomy.claim(CALENDAR_FAMILY, { role: 'row' });
  const props = def.props.define({
    index: {
      type: 'number',
      optional: true,
      constraints: { integer: true, min: 0, max: 9007199254740991 },
    },
  });
  const context = def.context.consumeOptional(CALENDAR_CONTEXT);
  const hidden = def.state.define<boolean>('hidden', { initialize: () => false });
  def.expose.state('hidden', hidden);
  const a = asAccessible();
  a.role('row');
  a.state('hidden', hidden);
  def.rule({ when: hidden, style: tw('hidden') });
  const sync = def.action('syncRow', (run) => {
    const c = run.get(context);
    const index = run.get(props.index);
    run.set(
      hidden,
      c.kind === 'none' || (index.kind === 'present' && index.value >= c.value.weekCount)
    );
  });
  def.observe([context, props.index], sync);
  def.lifecycle.onCreated(sync);
  def.lifecycle.onMounted(sync);
  return { hidden };
}

export function setupHeading(def: Definition) {
  def.anatomy.claim(CALENDAR_FAMILY, { role: 'heading' });
  const context = def.context.consumeOptional(CALENDAR_CONTEXT);
  const month = def.state.define<string>('month', { initialize: () => '' });
  const displayValue = def.state.define<string>('displayValue', { initialize: () => '' });
  def.expose.state('month', month);
  def.expose.state('displayValue', displayValue);
  const sync = def.action('syncHeading', (run) => {
    const c = run.get(context);
    if (c.kind === 'none') return;
    const next = c.value.month;
    const text = calendarDateLabel(`${next}-01`, c.value.locale, {
      month: 'long',
      year: 'numeric',
    });
    run.set(month, next);
    run.set(displayValue, text);
  });
  def.observe(context, sync);
  def.lifecycle.onCreated(sync);
  def.lifecycle.onMounted(sync);
  return { month, displayValue };
}

export function setupWeekday(def: Definition) {
  def.anatomy.claim(CALENDAR_FAMILY, { role: 'weekday' });
  const props = def.props.define({ offset: { type: 'number', default: 0 } });
  const context = def.context.consumeOptional(CALENDAR_CONTEXT);
  const weekday = def.state.define<number>('weekday', { initialize: () => 0 });
  const label = def.state.define<string>('label', { initialize: () => '' });
  const description = def.state.define<string>('description', { initialize: () => '' });
  def.expose.state('weekday', weekday);
  def.expose.state('label', label);
  const a = asAccessible();
  a.role('columnheader');
  a.name(description);
  const sync = def.action('syncWeekday', (run) => {
    const c = run.get(context);
    if (c.kind === 'none') return;
    const next = calendarWeekdayInfo(run.get(props.offset), c.value.weekStartsOn, c.value.locale);
    run.set(weekday, next.weekday);
    run.set(label, next.label);
    run.set(description, next.description);
  });
  def.observe([context, props.offset], sync);
  def.lifecycle.onCreated(sync);
  def.lifecycle.onMounted(sync);
  return { weekday, label, description };
}
