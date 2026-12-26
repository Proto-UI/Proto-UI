import { defineAsHook, definePrototype, type AsHook } from '@proto.ui/core/authoring';
import {
  projectCalendarNavigationCapture,
  setupCalendarNavigation04,
  type CalendarNavigationHookResult,
} from './navigation-setup';

export type { CalendarNavigationHookResult } from './navigation-setup';

export const asCalendarNext: AsHook<CalendarNavigationHookResult> = defineAsHook({
  name: 'as-calendar-next',
  setup(def) {
    return setupCalendarNavigation04(def, 1);
  },
  projectHandle: projectCalendarNavigationCapture,
});

const calendarNext = definePrototype({
  name: 'base-calendar-next',
  setup() {
    asCalendarNext();
    return (r) => r.el('div', {}, [r.slot()]);
  },
});

export default calendarNext;
