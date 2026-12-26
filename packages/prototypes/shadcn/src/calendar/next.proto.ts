import { definePrototype } from '@proto.ui/core/authoring';
import { asCalendarNext } from '@proto.ui/prototypes-base/calendar/next/proto';
import { setupShadcnCalendarNavigation04 } from './navigation-04';

const calendarNext = definePrototype({
  name: 'shadcn-calendar-next',
  setup(def) {
    const behavior = asCalendarNext();
    setupShadcnCalendarNavigation04(def, behavior);
    return (r) => r.el('div', {}, [r.slot()]);
  },
});

export { calendarNext, calendarNext as shadcnCalendarNext };
export default calendarNext;
