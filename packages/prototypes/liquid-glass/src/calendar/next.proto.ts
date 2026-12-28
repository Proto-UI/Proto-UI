import { definePrototype } from '@proto.ui/core/authoring';
import { asCalendarNext } from '@proto.ui/prototypes-base/calendar/next/proto';
import { setupLiquidGlassCalendarNavigation04 } from './navigation-04';

const calendarNext = definePrototype({
  name: 'liquid-glass-calendar-next',
  setup(def) {
    const behavior = asCalendarNext();
    setupLiquidGlassCalendarNavigation04(def, behavior);
    return (r) => r.el('div', {}, [r.slot()]);
  },
});

export { calendarNext, calendarNext as liquidGlassCalendarNext };
export default calendarNext;
