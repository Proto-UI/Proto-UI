import { defineAsHook, definePrototype, list, type Option } from '@proto.ui/core/authoring';
import { asCalendarRoot, asCalendarDay } from '../calendar/calendar.proto';
import { CALENDAR_CONTEXT } from '../calendar/shared';
import { asPopoverRoot } from '../popover/root.proto';
import { asPopoverTrigger } from '../popover/trigger.proto';
import { POPOVER_FAMILY } from '../popover/authoring';

export const asDatePickerRoot = defineAsHook({
  name: 'as-date-picker-root',
  setup(def) {
    const popover = asPopoverRoot();
    const calendar = asCalendarRoot();
    const mounted = def.state.define<boolean>('__authoring_pickerMounted', {
      initialize: () => false,
    });
    const requestSession = def.state.define<Option<{ id: number; openSessionId: number }>>(
      '__authoring_requestSession',
      { initialize: () => ({ kind: 'none' }) }
    );
    calendar.onSelectionRequest((run, id) => {
      if (run.get(mounted) && run.get(popover.open)) {
        run.set(requestSession, {
          kind: 'some',
          value: { id, openSessionId: run.get(popover.openSessionId) },
        });
      } else run.set(requestSession, { kind: 'none' });
    });
    const commit = def.derive(
      'selectionCommit',
      (read) => read.get(calendar.snapshot).selectionCommit
    );
    def.observe(
      commit,
      def.action('completePicker', (run) => {
        const next = run.get(calendar.snapshot);
        const completion = next.selectionCommit ?? {
          id: 0,
          complete: false,
          reason: 'programmatic',
        };
        const session = run.get(requestSession);
        if (session.kind === 'none' || completion.id !== session.value.id) return;
        run.set(requestSession, { kind: 'none' });
        if (
          !run.get(mounted) ||
          session.value.openSessionId !== run.get(popover.openSessionId) ||
          !completion.complete ||
          next.disabled ||
          next.readOnly ||
          !run.get(popover.open)
        )
          return;
        const roots = run.anatomy.order.partsOf(POPOVER_FAMILY, 'root');
        if (roots.length > 0)
          roots.at(0).call('request', false, 'date-selection', completion.reason);
      })
    );
    def.lifecycle.onMounted(
      def.action('mountPicker', (run) => {
        run.set(mounted, true);
      })
    );
    const retire = def.action('retirePicker', (run) => {
      run.set(mounted, false);
      run.set(requestSession, { kind: 'none' });
    });
    def.lifecycle.onUnmounted(retire);
    def.lifecycle.onBeforeDispose(retire);
    return { calendar, popover };
  },
});
export const datePickerRoot = definePrototype({
  name: 'base-date-picker-root',
  setup() {
    asDatePickerRoot();
    return (r) => r.el('div', {}, [r.slot()]);
  },
});

export const asDatePickerTrigger = defineAsHook({
  name: 'as-date-picker-trigger',
  setup: () => ({ trigger: asPopoverTrigger() }),
});
export const datePickerTrigger = definePrototype({
  name: 'base-date-picker-trigger',
  setup() {
    asDatePickerTrigger();
    return (r) => r.el('div', {}, [r.slot()]);
  },
});

export const asDatePickerDay = defineAsHook({
  name: 'as-date-picker-day',
  setup: () => ({ calendar: asCalendarDay() }),
  render: (r, day) => r.el('div', {}, [r.get(day.calendar.dayNumber)]),
});
export const datePickerDay = definePrototype({
  name: 'base-date-picker-day',
  setup() {
    const { calendar } = asDatePickerDay();
    return (r) => r.el('div', {}, [r.get(calendar.dayNumber)]);
  },
});

function formatValues(values: readonly string[], start: number, end: number): string {
  if (end <= start) return '';
  if (end === start + 1) return list.at(values, start, '');
  const middle = start + (end - start - ((end - start) % 2)) / 2;
  return formatValues(values, start, middle) + ', ' + formatValues(values, middle, end);
}

export const asDatePickerValue = defineAsHook({
  name: 'as-date-picker-value',
  setup(def) {
    const props = def.props.define({ placeholder: { type: 'string', default: 'Pick a date' } });
    const displayValue = def.state.define<string>('displayValue', { initialize: () => '' });
    def.expose.state('displayValue', displayValue);
    const context = def.context.consumeOptional(CALENDAR_CONTEXT);
    const sync = def.action('syncDisplay', (run) => {
      const consumed = run.get(context);
      if (consumed.kind === 'none') return;
      const c = consumed.value;
      const from = c.range.from ?? '';
      const to = c.range.to ?? '';
      const text =
        c.mode === 'multiple'
          ? formatValues(c.values, 0, c.values.length)
          : c.mode === 'range'
            ? from !== ''
              ? to !== ''
                ? from + ' – ' + to
                : from + ' …'
              : ''
            : c.value;
      run.set(displayValue, text === '' ? run.get(props.placeholder) : text);
    });
    def.observe([context, props.placeholder], sync);
    def.lifecycle.onCreated(sync);
    def.lifecycle.onMounted(sync);
    return { displayValue };
  },
  render: (r, result) => r.el('div', {}, [r.get(result.displayValue)]),
});
export const datePickerValue = definePrototype({
  name: 'base-date-picker-value',
  setup() {
    const value = asDatePickerValue();
    return (r) => r.el('div', {}, [r.get(value.displayValue)]);
  },
});

export default datePickerRoot;
