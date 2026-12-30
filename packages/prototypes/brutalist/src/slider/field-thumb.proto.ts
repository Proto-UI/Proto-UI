import type { SliderFieldThumbExposes } from '@proto.ui/prototypes-base/slider';
import type { SliderPartProps } from '@proto.ui/prototypes-base/slider';
import { useSliderPlacement } from './placement';
import { baseState } from '../transition/base-state';
import { definePrototype, tw, type Prototype } from '@proto.ui/core/authoring';
import { asSliderFieldThumb } from '@proto.ui/prototypes-base/slider';
import { BRUTALIST_FOCUS_TOKENS, BRUTALIST_FLAT_MOTION_TOKENS } from '../style';
export default definePrototype({
  name: 'brutalist-slider-field-thumb',
  setup(def) {
    const state = asSliderFieldThumb().stateHandles!;
    const disabled = baseState(def, 'disabled', state.disabled);
    const focusVisible = baseState(def, 'focusVisible', state.focusVisible);
    const active = baseState(def, 'active', state.pressed);
    def.rule({
      when: () => true,
      style: tw(
        'absolute block size-6 -translate-x-1/2 -translate-y-1/2 rounded-base border-2 border-black bg-secondary-background shadow-[2px_2px_0_0_#000] cursor-pointer outline-none select-none'
      ),
    });
    const motion = def.meta.preference('preference.reducedMotion');
    def.rule({
      when: (read) => read.get(motion) === 'no-preference',
      style: tw(BRUTALIST_FLAT_MOTION_TOKENS),
    });
    useSliderPlacement({
      orientation: state.orientation,
      direction: state.direction,
      horizontal: tw('top-1/2'),
      ltr: tw('left-[calc(var(--pui-display-percentage)*1%)]'),
      vertical: tw('left-1/2 top-auto bottom-[calc(var(--pui-display-percentage)*1%)] translate-y-1/2'),
      rtl: tw('left-auto right-[calc(var(--pui-display-percentage)*1%)] translate-x-1/2'),
    });
    def.rule({
      when: (w) => w.get(active) && !w.get(disabled),
      style: tw('bg-primary shadow-none'),
    });
    def.rule({
      when: (w) => w.get(focusVisible),
      style: tw(BRUTALIST_FOCUS_TOKENS),
    });
    def.rule({
      when: (w) => w.get(disabled),
      style: tw('opacity-50 cursor-not-allowed shadow-none'),
    });
    return (r) => r.slot();
  },
}) as Prototype<SliderPartProps, SliderFieldThumbExposes>;
