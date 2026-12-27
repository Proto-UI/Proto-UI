import { definePrototype, tw } from '@proto.ui/core/authoring';
import { asCalendarWeekdays } from '@proto.ui/prototypes-base/calendar/weekdays/proto';

export const calendarWeekdays = definePrototype({
  rootSurface: {
    resolution: { kind: 'host' },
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
  name: 'liquid-glass-calendar-weekdays',
  setup(def) {
    asCalendarWeekdays();
    def.rule({
      when: () => true,
      style: tw('grid w-full grid-cols-7'),
    });
    return (r) => r.slot();
  },
});

export { calendarWeekdays as liquidGlassCalendarWeekdays };
export default calendarWeekdays;
