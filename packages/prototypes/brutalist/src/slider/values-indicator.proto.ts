import type { Prototype } from '../transition/base-bridge';
import type { SliderValuesPartExposes } from '@proto.ui/prototypes-base/slider';
import type { SliderValuesPartProps } from '@proto.ui/prototypes-base/slider';
import { valuesIndicatorPlacement, useSliderPlacement } from './placement';
import { definePrototype, tw } from '@proto.ui/core/authoring';
import { asSliderValuesIndicator } from '@proto.ui/prototypes-base/slider';
export default definePrototype({
  name: 'brutalist-slider-values-indicator',
  setup(def) {
    const state = asSliderValuesIndicator().stateHandles!;
    def.rule({
      when: () => true,
      style: tw(
        'pointer-events-none absolute h-full w-[calc(var(--pui-extent)*1%)] rounded-sm bg-primary'
      ),
    });
    useSliderPlacement({
      orientation: state.orientation,
      direction: state.direction,
      ...valuesIndicatorPlacement,
    });
    return (r) => r.slot();
  },
}) as Prototype<SliderValuesPartProps, SliderValuesPartExposes>;
