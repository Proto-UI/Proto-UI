import type { SliderFieldThumbExposes } from '@proto.ui/prototypes-base/slider';
import type { SliderPartProps } from '@proto.ui/prototypes-base/slider';
import { fieldThumbPlacement, useSliderPlacement } from './placement';
import { baseState, type Prototype } from '../transition/base-bridge';
import { definePrototype, tw } from '@proto.ui/core/authoring';
import { asSliderFieldThumb } from '@proto.ui/prototypes-base/slider';
import { setupThumbPaint } from './thumb-paint';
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
        'absolute block size-6 -translate-x-1/2 -translate-y-1/2 rounded-base border-2 border-black outline-none select-none'
      ),
    });
    setupThumbPaint(def, disabled, active, focusVisible);
    useSliderPlacement({
      orientation: state.orientation,
      direction: state.direction,
      ...fieldThumbPlacement,
    });
    return (r) => r.slot();
  },
}) as Prototype<SliderPartProps, SliderFieldThumbExposes>;
