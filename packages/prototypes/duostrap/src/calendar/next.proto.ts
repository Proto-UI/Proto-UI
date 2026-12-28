import { definePrototype } from '@proto.ui/core/authoring';
import { asCalendarNext } from '@proto.ui/prototypes-base/calendar/next/proto';
import { setupDuostrapCalendarNavigation04 } from './navigation-04';

const calendarNext = definePrototype({
  name: 'duostrap-calendar-next',
  setup(def) {
    const behavior = asCalendarNext();
    setupDuostrapCalendarNavigation04(def, behavior);
    return (r) => r.el('div', {}, [r.slot()]);
  },
});

export { calendarNext, calendarNext as duostrapCalendarNext };
export default calendarNext;
