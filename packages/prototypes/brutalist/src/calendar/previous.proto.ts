import { definePrototype } from '@proto.ui/core/authoring';
import { asCalendarPrevious } from '@proto.ui/prototypes-base/calendar/previous/proto';
import { setupBrutalistCalendarNavigation04 } from './navigation-04';

const calendarPrevious = definePrototype({
  name: 'brutalist-calendar-previous',
  setup(def) {
    const behavior = asCalendarPrevious();
    setupBrutalistCalendarNavigation04(def, behavior);
    return (r) => r.el('div', {}, [r.slot()]);
  },
});

export { calendarPrevious, calendarPrevious as brutalistCalendarPrevious };
export default calendarPrevious;
