import { definePrototype, tw, type Prototype } from '@proto.ui/core/authoring';
import {
  asSliderValuesRoot,
  type SliderValuesRootProps,
  type SliderValuesRootExposes,
} from '@proto.ui/prototypes-base/slider';

// Duostrap has no multi-thumb Slider. This is a Proto extension using
// its forms/buttons palette, 14px/20px type and 4px corner vocabulary.
export default definePrototype({
  name: 'duostrap-slider-values-root',
  setup(def) {
    asSliderValuesRoot();
    const { orientation } = def.props.define({
      orientation: {
        type: 'enum',
        options: ['horizontal', 'vertical'],
        default: 'horizontal',
        empty: 'fallback',
      },
    });
    def.rule({
      when: () => true,
      style: tw(
        'flex w-full min-w-0 flex-wrap items-center gap-[10px] text-foreground text-[14px] leading-[20px]'
      ),
    });
    def.rule({
      when: (w) => w.get(orientation) === 'vertical',
      style: tw('h-full w-auto flex-col flex-nowrap'),
    });
    return (r) => r.slot();
  },
}) as unknown as Prototype<SliderValuesRootProps, SliderValuesRootExposes>;
