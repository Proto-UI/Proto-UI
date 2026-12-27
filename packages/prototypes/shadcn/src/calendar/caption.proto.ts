import { definePrototype, tw } from '@proto.ui/core/authoring';
import { asCalendarCaption } from '@proto.ui/prototypes-base/calendar/caption/proto';
import { SHADCN_STYLE_IDS, type ShadcnStyleId } from '../style-scope/ids';
import { setupShadcnStyleSelection04 } from '../style-scope/authoring';

const CAPTION_SIZE: Record<ShadcnStyleId, string> = {
  vega: 'h-8',
  nova: 'h-7',
  maia: 'h-8',
  lyra: 'h-7',
  mira: 'h-6',
  luma: 'h-8',
  sera: 'h-8',
  rhea: 'h-8',
  'new-york-v4': 'h-8',
};

export const calendarCaption = definePrototype({
  name: 'shadcn-calendar-caption',
  rootSurface: {
    resolution: {
      kind: 'host',
    },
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
  setup(def) {
    asCalendarCaption();
    const style = setupShadcnStyleSelection04(def, 'nova');
    // Base caption composes previous/heading/next instead of the source's
    // absolutely positioned nav sibling. This is the public Proto anatomy.
    def.rule({
      when: () => true,
      style: tw('flex w-full items-center justify-between gap-1'),
    });
    for (let i = 0; i < SHADCN_STYLE_IDS.length; i++) {
      const profile = SHADCN_STYLE_IDS[i]!;
      def.rule({
        when: (read) => read.get(style) === profile,
        style: tw(CAPTION_SIZE[profile]),
      });
    }
    return (r) => r.slot();
  },
});

export { calendarCaption as shadcnCalendarCaption };
export default calendarCaption;
