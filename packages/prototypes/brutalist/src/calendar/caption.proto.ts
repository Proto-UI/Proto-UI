import { definePrototype, tw } from '@proto.ui/core/authoring';
import { asCalendarCaption } from '@proto.ui/prototypes-base/calendar/caption/proto';

export const calendarCaption = definePrototype({
  name: 'brutalist-calendar-caption',
  setup(def) {
    asCalendarCaption();
    def.rule({
      when: () => true,
      style: tw('flex min-h-7 w-full items-center justify-between gap-1'),
    });
    return (r) => r.el('div', {}, [r.slot()]);
  },
});

export { calendarCaption as brutalistCalendarCaption };
export default calendarCaption;
