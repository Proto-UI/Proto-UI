import { defineAsHook, definePrototype, type AsHook } from '@proto.ui/core/authoring';
import {
  projectCalendarNavigationCapture,
  setupCalendarNavigation04,
  type CalendarNavigationHookResult,
} from './navigation-setup';

export type { CalendarNavigationHookResult } from './navigation-setup';

export const asCalendarPrevious: AsHook<CalendarNavigationHookResult> = defineAsHook({
  name: 'as-calendar-previous',
  setup(def) {
    return setupCalendarNavigation04(def, -1);
  },
  projectHandle: projectCalendarNavigationCapture,
});

const calendarPrevious = definePrototype({
  name: 'base-calendar-previous',
  setup() {
    asCalendarPrevious();
    return (r) => r.el('div', {}, [r.slot()]);
  },
});

export default calendarPrevious;
