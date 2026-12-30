import type { SliderValuesThumbExposes } from '@proto.ui/prototypes-base/slider';
import type { SliderValuesPartProps } from '@proto.ui/prototypes-base/slider';
import { valuesThumbPlacement, useSliderPlacement } from './placement';
import { baseState, type Prototype } from '../transition/base-bridge';
import { definePrototype, tw } from '@proto.ui/core/authoring';
import { asSliderValuesThumb } from '@proto.ui/prototypes-base/slider';
import { setupThumbPaint } from './thumb-paint';
export default definePrototype({
  name: 'brutalist-slider-values-thumb',
  setup(def) {
    const state = asSliderValuesThumb().stateHandles!;
    const disabled = baseState(def, 'disabled', state.disabled);
    const focusVisible = baseState(def, 'focusVisible', state.focusVisible);
    const active = baseState(def, 'active', state.dragging);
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
      ...valuesThumbPlacement,
    });
    return (r) => r.slot();
  },
}) as Prototype<SliderValuesPartProps, SliderValuesThumbExposes>;
