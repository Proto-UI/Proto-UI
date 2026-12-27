import { definePrototype, tw } from '@proto.ui/core/authoring';
import { asFormReset } from '@proto.ui/prototypes-base/form/reset/proto';
import {
  BRUTALIST_STRUCTURE_TOKENS,
  BRUTALIST_HOVER_LIFT_TOKENS,
  BRUTALIST_PRESS_TOKENS,
  BRUTALIST_MOTION_HIT_TOKENS,
  BRUTALIST_FOCUS_TOKENS,
  BRUTALIST_DISABLED_TOKENS,
  BRUTALIST_ACTION_MOTION_TOKENS,
} from '../style';

// Passive brutalist Button paint; Base Form remains the sole action owner.
// Keep rules in the owning setup so source lowering can resolve the actual borrowed states.
const formReset = definePrototype({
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
  name: 'brutalist-form-reset',
  setup(def) {
    const { disabled, hovered, pressed, focusVisible } = asFormReset();
    def.rule({
      when: () => true,
      style: tw(
        'inline-flex shrink-0 items-center justify-center gap-2 whitespace-nowrap select-none cursor-pointer font-sans font-medium h-10 px-4 text-sm'
      ),
    });
    def.rule({ when: () => true, style: tw(BRUTALIST_STRUCTURE_TOKENS) });
    def.rule({ when: () => true, style: tw('bg-secondary-background text-foreground') });
    // P-BRUTALIST-FORM-ACTION-MOTION: paint timing only; Base owns action.
    const motion = def.meta.preference('preference.reducedMotion');
    def.rule({
      when: (read) => read.get(motion) === 'no-preference',
      style: tw(BRUTALIST_ACTION_MOTION_TOKENS),
    });
    def.rule({
      when: (read) => read.get(motion) !== 'no-preference',
      style: tw('transition-none'),
    });
    def.rule({
      when: (read) => read.get(hovered) === true,
      style: tw(`${BRUTALIST_HOVER_LIFT_TOKENS} ${BRUTALIST_MOTION_HIT_TOKENS}`),
    });
    def.rule({
      when: (read) => read.get(pressed) === true,
      style: tw(`${BRUTALIST_PRESS_TOKENS} ${BRUTALIST_MOTION_HIT_TOKENS}`),
    });
    def.rule({
      when: (read) => read.get(focusVisible) === true,
      style: tw(BRUTALIST_FOCUS_TOKENS),
    });
    def.rule({
      when: (read) => read.get(disabled) === true,
      style: tw(BRUTALIST_DISABLED_TOKENS),
    });
    return (r) => r.slot();
  },
});

export default formReset;
