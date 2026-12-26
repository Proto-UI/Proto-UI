import { definePrototype } from '@proto.ui/core/authoring';
import { asCalendarPrevious } from '@proto.ui/prototypes-base/calendar/previous/proto';
import { setupLiquidGlassCalendarNavigation04 } from './navigation-04';

const calendarPrevious = definePrototype({
  name: 'liquid-glass-calendar-previous',
  setup(def) {
    const behavior = asCalendarPrevious();
    setupLiquidGlassCalendarNavigation04(def, behavior);
    return (r) => r.el('div', {}, [r.slot()]);
  },
});

export { calendarPrevious, calendarPrevious as liquidGlassCalendarPrevious };
export default calendarPrevious;
