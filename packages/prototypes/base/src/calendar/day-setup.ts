import {
  asAccessible,
  asFocusable,
  asTrigger,
  list,
  text,
  type StateHandle,
  type Option,
  tw,
  type ActionContext,
  type Definition,
  type KeyFacts,
  type PressCommitFacts,
  type Renderer,
} from '@proto.ui/core/authoring';
import { addDays, addMonths, dateAvailable, monthDays, ordinal, truncate } from './civil';
import { calendarDateLabel } from './labels';
import { calendarDaySelection } from './selection';
import { CALENDAR_CONTEXT, CALENDAR_FAMILY, initial } from './shared';
import type { CalendarContext } from './shared';

function scanAvailableDate(
  start: string,
  step: number,
  min: string,
  max: string,
  unavailable: readonly string[],
  limit: { min?: string; max?: string; maxAttempts?: number } = {}
): string {
  const lower = ordinal(limit.min ?? '');
  const upper = ordinal(limit.max ?? '');
  const maxAttempts = limit.maxAttempts ?? 366;
  let candidate = start;
  for (let attempts = 0; attempts <= maxAttempts; attempts++) {
    const day = ordinal(candidate);
    const before = day < lower || day < ordinal(min);
    const after = (upper >= 0 && day > upper) || (max !== '' && day > ordinal(max));
    if ((before && step < 0) || (after && step > 0)) return '';
    if (!before && !after && day >= 0 && !list.contains(unavailable, candidate)) return candidate;
    const next = addDays(candidate, step);
    if (next === candidate) return '';
    candidate = next;
  }
  return '';
}

type NavigationPolicy = Pick<
  CalendarContext,
  'min' | 'max' | 'unavailable' | 'direction' | 'weekStartsOn'
>;

function navigationTarget(currentDate: string, c: NavigationPolicy, event: KeyFacts) {
  const current = ordinal(currentDate);
  if (current < 0) return '';
  const min = ordinal(c.min) >= 0 ? c.min : '';
  const max = ordinal(c.max) >= 0 ? c.max : '';
  const clampDate = (value: string) => {
    let clamped = value;
    if (ordinal(clamped) < ordinal(min)) clamped = min;
    if (max !== '' && ordinal(clamped) > ordinal(max)) clamped = max;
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
    const weekOffset = (((current + 6) % 7) - c.weekStartsOn + 7) % 7;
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
    if (target === '') {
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
  return target;
}

function dayText(date: string) {
  return text.sliceUtf16(date, text.sliceUtf16(date, 8, 9) === '0' ? 9 : 8, 10);
}

export function setupDay(def: Definition) {
  def.anatomy.claim(CALENDAR_FAMILY, { role: 'day' });
  const props = def.props.define({
    date: { type: 'string', default: '' },
    offset: { type: 'number', default: 0 },
    disabled: { type: 'boolean', default: false },
  });
  const context = def.context.consumeOptional(CALENDAR_CONTEXT);
  // 默认行为判定只能读取本地状态，和导航动作共享同一份日期约束。
  const navigation = def.state.define<Option<NavigationPolicy>>('navigation', {
    initialize: () => ({ kind: 'none' }),
  });
  const syncNavigation = def.action('syncNavigation', (run) => {
    const owner = run.get(context);
    if (owner.kind === 'none') {
      run.set(navigation, { kind: 'none' });
      return;
    }
    const { min, max, unavailable, direction, weekStartsOn } = owner.value;
    run.set(navigation, {
      kind: 'some',
      value: { min, max, unavailable, direction, weekStartsOn },
    });
  });
  def.observe(context, syncNavigation);
  def.lifecycle.onMounted(syncNavigation);
  const date = def.state.define<string>('date', { initialize: () => '' });
  const selected = def.state.define<boolean>('selected', { initialize: () => false });
  const rangeStart = def.state.define<boolean>('rangeStart', { initialize: () => false });
  const rangeEnd = def.state.define<boolean>('rangeEnd', { initialize: () => false });
  const rangeMiddle = def.state.define<boolean>('rangeMiddle', { initialize: () => false });
  const rangePending = def.state.define<boolean>('rangePending', { initialize: () => false });
  const disabled = def.state.define<boolean>('disabled', { initialize: () => false });
  const outside = def.state.define<boolean>('outside', { initialize: () => false });
  const hidden = def.state.define<boolean>('hidden', { initialize: () => false });
  const today = def.state.define<boolean>('today', { initialize: () => false });
  const hovered = def.state.define<boolean>('hovered', { initialize: () => false });
  const pressed = def.state.define<boolean>('pressed', { initialize: () => false });
  const dateLabel = def.state.define<string>('dateLabel', { initialize: () => '' });
  const current = def.state.define<'date' | 'false'>('current', { initialize: () => 'false' });
  const focus = asFocusable();
  const participates = def.derive('participates', (read) => {
    const c = read.get(context);
    return c.kind === 'some' && !read.get(disabled) && c.value.active === read.get(date);
  });
  focus.configure({ disabled, participates });
  asTrigger();
  const a11y = asAccessible();
  a11y.role('gridcell');
  a11y.name(dateLabel);
  a11y.state('current', current);
  a11y.state('selected', selected);
  a11y.state('hidden', hidden);
  a11y.state('disabled', disabled);
  const states = {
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
  };
  def.expose.state('date', date);
  def.expose.state('selected', selected);
  def.expose.state('rangeStart', rangeStart);
  def.expose.state('rangeEnd', rangeEnd);
  def.expose.state('rangeMiddle', rangeMiddle);
  def.expose.state('rangePending', rangePending);
  def.expose.state('disabled', disabled);
  def.expose.state('outside', outside);
  def.expose.state('hidden', hidden);
  def.expose.state('today', today);
  def.expose.state('hovered', hovered);
  def.expose.state('pressed', pressed);
  def.expose.state('focused', focus.focused);
  def.expose.state('focusVisible', focus.focusVisible);
  def.rule({ when: hidden, style: tw('hidden') });
  def.expose.method('focusSelf', focus.focusSelf);
  const collectionIndex = def.state.define<number>('collectionIndex', { initialize: () => -1 });
  const collectionTotal = def.state.define<number>('collectionTotal', { initialize: () => 0 });
  const collectionFirst = def.state.define<boolean>('collectionFirst', { initialize: () => false });
  const collectionLast = def.state.define<boolean>('collectionLast', { initialize: () => false });
  const syncPosition = def.action('syncPosition', (run) => {
    let index = -1;
    let total = 0;
    try {
      index = run.anatomy.order.indexOfSelf(CALENDAR_FAMILY);
      total = run.anatomy.order.partsOf(CALENDAR_FAMILY, 'day').length;
    } catch (error) {
      if (((error as { code?: string })?.code ?? '') !== 'ANATOMY_CLAIM_INVALID') throw error;
    }
    run.set(collectionIndex, index);
    run.set(collectionTotal, total);
    run.set(collectionFirst, index === 0);
    run.set(collectionLast, index >= 0 && index === total - 1);
  });
  def.anatomy.subscribeParts(CALENDAR_FAMILY, 'day', syncPosition);
  def.lifecycle.onMounted(syncPosition);
  def.expose.state('collectionIndex', collectionIndex);
  def.expose.state('collectionTotal', collectionTotal);
  def.expose.state('collectionFirst', collectionFirst);
  def.expose.state('collectionLast', collectionLast);
  def.expose.action(
    'getCollectionItem',
    def.action('getCollectionItem', (run) => ({
      value: run.get(date),
      disabled: run.get(disabled),
      index: run.get(collectionIndex),
      total: run.get(collectionTotal),
      first: run.get(collectionFirst),
      last: run.get(collectionLast),
    }))
  );
  const clear = (run: ActionContext) => {
    run.set(hovered, false);
    run.set(pressed, false);
  };
  const mounted = def.state.define<boolean>('__authoring_dayMounted', { initialize: () => false });
  const handledFocusRequest = def.state.define<number>('__authoring_handledFocusRequest', {
    initialize: () => 0,
  });
  const sync = (run: ActionContext) => {
    const owner = run.get(context);
    const c = owner.kind === 'some' ? owner.value : initial;
    const explicit = run.get(props.date);
    const next =
      owner.kind === 'none'
        ? ''
        : explicit !== ''
          ? explicit
          : (monthDays(c.month, c.weekStartsOn, c.fixedWeeks)[truncate(run.get(props.offset))] ??
            '');
    if (next !== run.get(date)) clear(run);
    run.set(date, next);
    run.set(hidden, next === '');
    const facts = calendarDaySelection(next, c.mode, c.value, c.values, c.range);
    run.set(selected, facts.selected);
    run.set(rangeStart, facts.rangeStart);
    run.set(rangeEnd, facts.rangeEnd);
    run.set(rangeMiddle, facts.rangeMiddle);
    run.set(rangePending, facts.rangePending);
    run.set(outside, owner.kind === 'some' && text.sliceUtf16(next, 0, 7) !== c.month);
    run.set(today, next !== '' && next === c.today);
    run.set(current, run.get(today) ? 'date' : 'false');
    run.set(dateLabel, calendarDateLabel(next, c.locale));
    run.set(
      disabled,
      owner.kind === 'none' ||
        c.disabled ||
        run.get(props.disabled) ||
        !dateAvailable(next, c.min, c.max, c.unavailable)
    );
    if (run.get(disabled)) clear(run);
    if (
      run.get(mounted) &&
      !run.get(disabled) &&
      c.active === next &&
      (c.focusRequest?.date ?? '') === next &&
      (c.focusRequest?.id ?? 0) !== run.get(handledFocusRequest)
    ) {
      run.set(handledFocusRequest, c.focusRequest?.id ?? 0);
      run.focusSelf({ reason: 'keyboard' });
    }
  };
  const syncDay = def.action('syncDay', sync);
  def.observe([context, props.date, props.disabled, props.offset], syncDay);
  def.lifecycle.onCreated(syncDay);
  def.lifecycle.onMounted(
    def.action('mountDay', (run) => {
      run.set(mounted, true);
      sync(run);
    })
  );
  def.lifecycle.onUpdated(syncDay);
  def.lifecycle.onUnmounted(
    def.action('unmountDay', (run) => {
      run.set(mounted, false);
      clear(run);
      run.set(collectionIndex, -1);
      run.set(collectionTotal, 0);
      run.set(collectionFirst, false);
      run.set(collectionLast, false);
    })
  );
  const clearInteraction = def.action('clearInteraction', clear);
  def.event.on(
    'pointer.enter',
    def.action('hoverDay', (run) => {
      if (!run.get(disabled)) run.set(hovered, true);
    })
  );
  def.event.on(
    'pointer.down',
    def.action('pressDay', (run) => {
      if (!run.get(disabled)) run.set(pressed, true);
    })
  );
  def.event.on(
    'pointer.up',
    def.action('releaseDay', (run) => run.set(pressed, false))
  );
  def.event.on('pointer.leave', clearInteraction);
  def.event.on('pointer.cancel', clearInteraction);
  def.event.on('press.cancel', clearInteraction);
  const activate = (run: ActionContext, reason: 'keyboard' | 'pointer') => {
    run.set(pressed, false);
    if (run.get(disabled)) return;
    const roots = run.anatomy.order.partsOf(CALENDAR_FAMILY, 'root');
    if (roots.length > 0) roots.at(0).call('requestValue', run.get(date), reason);
  };
  a11y.action(
    'activate',
    def.action('activate', (run) => activate(run, 'pointer'))
  );
  def.event.on(
    'press.commit',
    def.action('commitDay', (run, event: PressCommitFacts) =>
      activate(run, Boolean(event.key) ? 'keyboard' : 'pointer')
    )
  );
  const acceptsKey = (event: KeyFacts) => !event.ctrlKey && !event.metaKey && !event.altKey;
  def.event.on(
    'key.down',
    def.action('navigate', (run, event: KeyFacts) => {
      if (!run.get(focus.focused) || run.get(disabled) || !acceptsKey(event)) return;
      const c = run.get(navigation);
      if (c.kind === 'none') return;
      const target = navigationTarget(run.get(date), c.value, event);
      if (target === '') return;
      const roots = run.anatomy.order.partsOf(CALENDAR_FAMILY, 'root');
      if (roots.length > 0) roots.at(0).call('navigate', text.sliceUtf16(target, 0, 7), target);
    }),
    {
      preventDefault: (read, event) => {
        if (!read.get(focus.focused) || read.get(disabled) || !acceptsKey(event)) return false;
        const c = read.get(navigation);
        return (
          event.key === ' ' ||
          (c.kind === 'some' && navigationTarget(read.get(date), c.value, event) !== '')
        );
      },
    }
  );
  return {
    ...states,
    focused: focus.focused,
    focusVisible: focus.focusVisible,
    dateLabel,
    current,
    collectionIndex,
    collectionTotal,
    collectionFirst,
    collectionLast,
  };
}

export function renderDay(r: Renderer, day: { date: StateHandle<string> }) {
  return r.el('div', {}, [dayText(r.get(day.date))]);
}
