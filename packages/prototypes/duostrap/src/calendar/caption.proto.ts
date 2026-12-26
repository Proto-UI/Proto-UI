import { definePrototype, tw } from '@proto.ui/core/authoring';
import { asCalendarCaption } from '@proto.ui/prototypes-base/calendar/caption/proto';

export const calendarCaption = definePrototype({
  name: 'duostrap-calendar-caption',
  setup(def) {
    asCalendarCaption();
    def.rule({
      when: () => true,
      style: tw('flex w-full items-center justify-between gap-[5px]'),
    });
    return (r) => r.el('div', {}, [r.slot()]);
  },
});

export { calendarCaption as duostrapCalendarCaption };
export default calendarCaption;
