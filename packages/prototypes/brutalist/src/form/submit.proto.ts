import { definePrototype, tw } from '@proto.ui/core/authoring';
import { asFormSubmit } from '@proto.ui/prototypes-base/form/submit/proto';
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
const formSubmit = definePrototype({
  name: 'brutalist-form-submit',
  setup(def) {
    const { disabled, hovered, pressed, focusVisible } = asFormSubmit();
    def.rule({
      when: () => true,
      style: tw(
        'inline-flex shrink-0 items-center justify-center gap-2 whitespace-nowrap select-none cursor-pointer font-sans font-medium h-10 px-4 text-sm'
      ),
    });
    def.rule({ when: () => true, style: tw(BRUTALIST_STRUCTURE_TOKENS) });
    def.rule({ when: () => true, style: tw('bg-main text-main-foreground') });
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
    return (r) => r.el('div', {}, [r.slot()]);
  },
});

export default formSubmit;
