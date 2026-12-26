import { definePrototype, tw } from '@proto.ui/core/authoring';
import { asCalendarWeekdays } from '@proto.ui/prototypes-base/calendar/weekdays/proto';

export const calendarWeekdays = definePrototype({
  name: 'liquid-glass-calendar-weekdays',
  setup(def) {
    asCalendarWeekdays();
    def.rule({
      when: () => true,
      style: tw('grid w-full grid-cols-7'),
    });
    return (r) => r.el('div', {}, [r.slot()]);
  },
});

export { calendarWeekdays as liquidGlassCalendarWeekdays };
export default calendarWeekdays;
