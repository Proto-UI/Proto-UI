import { defineAsHook, definePrototype } from '@proto.ui/core/authoring';
import { setupRoot } from './root-setup';
import { setupDay } from './day-setup';
import { setupGrid, setupHeading, setupRow, setupWeekday } from './parts-setup';

export const asCalendarRoot = defineAsHook({ name: 'as-calendar-root', setup: setupRoot });
const calendarRoot = definePrototype({
  name: 'base-calendar-root',
  setup() {
    asCalendarRoot();
    return (r) => r.el('div', {}, [r.slot()]);
  },
});

export const asCalendarDay = defineAsHook({
  name: 'as-calendar-day',
  setup: setupDay,
  render: (r, day) => r.el('div', {}, [r.get(day.dayNumber)]),
});
export const calendarDay = definePrototype({
  name: 'base-calendar-day',
  setup() {
    const day = asCalendarDay();
    return (r) => r.el('div', {}, [r.get(day.dayNumber)]);
  },
});

export const asCalendarGrid = defineAsHook({ name: 'as-calendar-grid', setup: setupGrid });
export const asCalendarRow = defineAsHook({ name: 'as-calendar-row', setup: setupRow });
export const asCalendarHeading = defineAsHook({
  name: 'as-calendar-heading',
  setup: setupHeading,
  render: (r, result) => r.el('div', {}, [r.get(result.displayValue)]),
});
export const asCalendarWeekday = defineAsHook({
  name: 'as-calendar-weekday',
  setup: setupWeekday,
  render: (r, result) => r.el('div', {}, [r.get(result.label)]),
});
export const calendarGrid = definePrototype({
  name: 'base-calendar-grid',
  setup() {
    asCalendarGrid();
    return (r) => r.el('div', {}, [r.slot()]);
  },
});
export const calendarRow = definePrototype({
  name: 'base-calendar-row',
  setup() {
    asCalendarRow();
    return (r) => r.el('div', {}, [r.slot()]);
  },
});
export const calendarHeading = definePrototype({
  name: 'base-calendar-heading',
  setup() {
    const heading = asCalendarHeading();
    return (r) => r.el('div', {}, [r.get(heading.displayValue)]);
  },
});
export const calendarWeekday = definePrototype({
  name: 'base-calendar-weekday',
  setup() {
    const day = asCalendarWeekday();
    return (r) => r.el('div', {}, [r.get(day.label)]);
  },
});

export { calendarRoot };
export default calendarRoot;
