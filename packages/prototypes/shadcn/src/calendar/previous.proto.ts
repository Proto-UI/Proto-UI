import { definePrototype } from '@proto.ui/core/authoring';
import { asCalendarPrevious } from '@proto.ui/prototypes-base/calendar/previous/proto';
import { setupShadcnCalendarNavigation04 } from './navigation-04';

const calendarPrevious = definePrototype({
  name: 'shadcn-calendar-previous',
  setup(def) {
    const behavior = asCalendarPrevious();
    setupShadcnCalendarNavigation04(def, behavior);
    return (r) => r.el('div', {}, [r.slot()]);
  },
});

export { calendarPrevious, calendarPrevious as shadcnCalendarPrevious };
export default calendarPrevious;
