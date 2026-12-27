import {
  asAccessible,
  defineAsHook,
  definePrototype,
  type AsHook,
  type StateHandle,
} from '@proto.ui/core/authoring';
import { CALENDAR_FAMILY } from './authoring';

export type CalendarCaptionHookResult = {
  readonly a11yLabel: StateHandle<string>;
};

export const asCalendarCaption: AsHook<CalendarCaptionHookResult> = defineAsHook({
  name: 'as-calendar-caption',
  setup(def) {
    def.anatomy.claim(CALENDAR_FAMILY, { role: 'caption' });
    const props = def.props.define({
      a11yLabel: { type: 'string', default: 'Calendar navigation', empty: 'fallback' },
    });
    const a11yLabel = def.state.define<string>('a11yLabel', {
      initialize: (read) => read.get(props.a11yLabel),
    });
    const sync = def.action('syncLabel', (run) => {
      run.set(a11yLabel, run.get(props.a11yLabel));
    });
    def.observe(props.a11yLabel, sync);
    def.lifecycle.onCreated(sync);
    const accessible = asAccessible();
    accessible.role('group');
    accessible.name(a11yLabel);
    return { a11yLabel };
  },
  projectHandle(captured: any) {
    return {
      ...captured,
      getAsHookHandle: () => undefined,
    };
  },
});

export const calendarCaption = definePrototype({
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
  name: 'base-calendar-caption',
  setup() {
    asCalendarCaption();
    return (r) => r.slot();
  },
});

export default calendarCaption;
