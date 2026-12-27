import { definePrototype, tw } from '@proto.ui/core/authoring';
import { asCalendarWeekdays } from '@proto.ui/prototypes-base/calendar/weekdays/proto';

export const calendarWeekdays = definePrototype({
  rootSurface: {
    resolution: { kind: 'host' },
    layout: {
      kind: 'explicit',
      targets: {
        react: 'inline-grid',
        vue3: 'inline-grid',
        vue2: 'inline-grid',
        'web-components': 'inline-grid',
        gpui: 'box',
        flutter: 'box',
      },
    },
  },
  name: 'duostrap-calendar-weekdays',
  setup(def) {
    asCalendarWeekdays();
    def.rule({
      when: () => true,
      style: tw('grid w-full grid-cols-7 border-b border-border'),
    });
    return (r) => r.slot();
  },
});

export { calendarWeekdays as duostrapCalendarWeekdays };
export default calendarWeekdays;
