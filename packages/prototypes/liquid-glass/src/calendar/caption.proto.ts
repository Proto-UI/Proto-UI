import { definePrototype, tw } from '@proto.ui/core/authoring';
import { asCalendarCaption } from '@proto.ui/prototypes-base/calendar/caption/proto';

export const calendarCaption = definePrototype({
  rootSurface: {
    resolution: { kind: 'host' },
    layout: {
      kind: 'explicit',
      targets: {
        react: 'flex',
        vue3: 'flex',
        vue2: 'flex',
        'web-components': 'flex',
        gpui: 'row',
        flutter: 'row',
      },
    },
  },
  name: 'liquid-glass-calendar-caption',
  setup(def) {
    asCalendarCaption();
    def.rule({
      when: () => true,
      style: tw('flex h-9 w-full items-center justify-between gap-2'),
    });
    return (r) => r.slot();
  },
});

export { calendarCaption as liquidGlassCalendarCaption };
export default calendarCaption;
