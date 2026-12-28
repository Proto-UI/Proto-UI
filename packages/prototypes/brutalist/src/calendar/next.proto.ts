import { definePrototype } from '@proto.ui/core/authoring';
import { asCalendarNext } from '@proto.ui/prototypes-base/calendar/next/proto';
import { setupBrutalistCalendarNavigation04 } from './navigation-04';

const calendarNext = definePrototype({
  name: 'brutalist-calendar-next',
  setup(def) {
    const behavior = asCalendarNext();
    setupBrutalistCalendarNavigation04(def, behavior);
    return (r) => r.el('div', {}, [r.slot()]);
  },
});

export { calendarNext, calendarNext as brutalistCalendarNext };
export default calendarNext;
