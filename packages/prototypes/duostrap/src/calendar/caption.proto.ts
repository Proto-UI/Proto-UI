import { definePrototype, tw } from '@proto.ui/core/authoring';
import { asCalendarCaption } from '@proto.ui/prototypes-base/calendar/caption/proto';

export const calendarCaption = definePrototype({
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
  name: 'duostrap-calendar-caption',
  setup(def) {
    asCalendarCaption();
    def.rule({
      when: () => true,
      style: tw('flex w-full items-center justify-between gap-[5px]'),
    });
    return (r) => r.slot();
  },
});

export { calendarCaption as duostrapCalendarCaption };
export default calendarCaption;
