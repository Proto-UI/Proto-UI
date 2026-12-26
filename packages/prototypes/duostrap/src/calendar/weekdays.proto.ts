import { definePrototype, tw } from '@proto.ui/core/authoring';
import { asCalendarWeekdays } from '@proto.ui/prototypes-base/calendar/weekdays/proto';

export const calendarWeekdays = definePrototype({
  name: 'duostrap-calendar-weekdays',
  setup(def) {
    asCalendarWeekdays();
    def.rule({
      when: () => true,
      style: tw('grid w-full grid-cols-7 border-b border-border'),
    });
    return (r) => r.el('div', {}, [r.slot()]);
  },
});

export { calendarWeekdays as duostrapCalendarWeekdays };
export default calendarWeekdays;
