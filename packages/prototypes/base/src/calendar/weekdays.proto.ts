import { asAccessible, defineAsHook, definePrototype, type AsHook } from '@proto.ui/core/authoring';
import { CALENDAR_FAMILY } from './authoring';

export const asCalendarWeekdays: AsHook<void> = defineAsHook({
  name: 'as-calendar-weekdays',
  setup(def) {
    def.anatomy.claim(CALENDAR_FAMILY, { role: 'weekdays' });
    asAccessible().role('row');
  },
});

export const calendarWeekdays = definePrototype({
  rootSurface: {
    resolution: { kind: 'host' },
    layout: {
      kind: 'explicit',
      targets: {
        react: 'block',
        vue3: 'block',
        vue2: 'block',
        'web-components': 'block',
        gpui: 'box',
        flutter: 'box',
      },
    },
  },
  name: 'base-calendar-weekdays',
  setup() {
    asCalendarWeekdays();
    return (r) => r.slot();
  },
});

export default calendarWeekdays;
