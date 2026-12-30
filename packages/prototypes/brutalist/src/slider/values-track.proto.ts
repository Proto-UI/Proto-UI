import type { SliderValuesPartExposes } from '@proto.ui/prototypes-base/slider';
import type { SliderValuesPartProps } from '@proto.ui/prototypes-base/slider';
import { baseState, type Prototype } from '../transition/base-bridge';
import { definePrototype, tw } from '@proto.ui/core/authoring';
import { asSliderValuesTrack } from '@proto.ui/prototypes-base/slider';
export default definePrototype({
  name: 'brutalist-slider-values-track',
  setup(def) {
    const state = asSliderValuesTrack().stateHandles!;
    const orientation = baseState(def, 'orientation', state.orientation);
    const disabled = baseState(def, 'disabled', state.disabled);
    def.rule({
      when: () => true,
      style: tw(
        'relative block touch-none select-none rounded-base border-2 border-black bg-secondary-background'
      ),
    });
    def.rule({
      when: (w) => w.get(orientation) === 'horizontal',
      style: tw('h-4 w-full'),
    });
    def.rule({
      when: (w) => w.get(orientation) === 'vertical',
      style: tw('h-48 w-4'),
    });
    def.rule({
      when: (w) => w.get(disabled),
      style: tw('opacity-50'),
    });
    return (r) => r.slot();
  },
}) as Prototype<SliderValuesPartProps, SliderValuesPartExposes>;
