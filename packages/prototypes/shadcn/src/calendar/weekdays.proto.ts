import { definePrototype, tw } from '@proto.ui/core/authoring';
import { asCalendarWeekdays } from '@proto.ui/prototypes-base/calendar/weekdays/proto';

export const calendarWeekdays = definePrototype({
  name: 'shadcn-calendar-weekdays',
  rootSurface: {
    resolution: {
      kind: 'host',
    },
    layout: {
      kind: 'explicit',
      targets: {
        react: 'grid',
        vue3: 'grid',
        vue2: 'grid',
        'web-components': 'grid',
        gpui: 'box',
        flutter: 'box',
      },
    },
  },
  setup(def) {
    asCalendarWeekdays();
    def.rule({
      when: () => true,
      style: tw('grid w-full grid-cols-7'),
    });
    return (r) => r.slot();
  },
});

export { calendarWeekdays as shadcnCalendarWeekdays };
export default calendarWeekdays;
