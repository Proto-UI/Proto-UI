import { definePrototype, tw } from '@proto.ui/core/authoring';
import { asHoverCardTrigger } from '@proto.ui/prototypes-base/hover-card/trigger/proto';
import {
  BRUTALIST_ACTION_MOTION_TOKENS,
  BRUTALIST_DISABLED_TOKENS,
  BRUTALIST_FOCUS_TOKENS,
  BRUTALIST_HOVER_LIFT_TOKENS,
  BRUTALIST_MOTION_HIT_TOKENS,
} from '../style';

const TRIGGER_BASE_TOKENS =
  'inline-flex cursor-pointer items-center rounded-base border-2 border-black bg-main px-3 py-1.5 font-sans text-sm leading-5 font-medium text-main-foreground shadow-[4px_4px_0_0_#000] outline-none';

const hoverCardTrigger = definePrototype({
  rootSurface: {
    resolution: { kind: 'host' },
    layout: {
      kind: 'explicit',
      targets: {
        react: 'inline-flex',
        vue3: 'inline-flex',
        vue2: 'inline-flex',
        'web-components': 'inline-flex',
        gpui: 'row',
        flutter: 'row',
      },
    },
  },
  name: 'brutalist-hover-card-trigger',
  setup(def) {
    // P-BRUTALIST-HOVER-CARD-TRIGGER-BASE-INHERITANCE
    const hoverCard = asHoverCardTrigger();
    const { disabled, hovered, focusVisible } = hoverCard;
    const reducedMotion = def.meta.preference('preference.reducedMotion');

    // P-BRUTALIST-HOVER-CARD-TRIGGER-PAIR-INVARIANT,
    // P-BRUTALIST-HOVER-CARD-TRIGGER-VISUAL-GRAMMAR
    def.rule({ when: () => true, style: tw(TRIGGER_BASE_TOKENS) });

    // Raised controls: keep the engage timing under no-preference only.
    def.rule({
      when: (read) => read.get(reducedMotion) === 'no-preference',
      style: tw(BRUTALIST_ACTION_MOTION_TOKENS),
    });
    def.rule({
      when: (read) => read.get(reducedMotion) !== 'no-preference',
      style: tw('transition-none'),
    });
    // P-BRUTALIST-HOVER-CARD-TRIGGER-INTERACTION
    // Retain the original pointer hit envelope while settled into the 4px hard shadow.
    def.rule({
      when: (read) => read.get(hovered),
      style: tw(`${BRUTALIST_HOVER_LIFT_TOKENS} ${BRUTALIST_MOTION_HIT_TOKENS}`),
    });

    def.rule({
      when: (read) => read.get(focusVisible),
      style: tw(BRUTALIST_FOCUS_TOKENS),
    });

    def.rule({
      when: (read) => read.get(disabled),
      style: tw(BRUTALIST_DISABLED_TOKENS),
    });
    return (r) => r.slot();
  },
});

/** P-BRUTALIST-HOVER-CARD-TRIGGER-ENTRY */

export default hoverCardTrigger;
