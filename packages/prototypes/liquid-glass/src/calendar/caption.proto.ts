import { definePrototype, tw } from '@proto.ui/core/authoring';
import { asCalendarCaption } from '@proto.ui/prototypes-base/calendar/caption/proto';

export const calendarCaption = definePrototype({
  name: 'liquid-glass-calendar-caption',
  setup(def) {
    asCalendarCaption();
    def.rule({
      when: () => true,
      style: tw('flex h-9 w-full items-center justify-between gap-2'),
    });
    return (r) => r.el('div', {}, [r.slot()]);
  },
});

export { calendarCaption as liquidGlassCalendarCaption };
export default calendarCaption;
