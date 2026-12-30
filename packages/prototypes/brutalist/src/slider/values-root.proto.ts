import type { Prototype } from '../transition/base-bridge';
import type {
  SliderValuesRootProps,
  SliderValuesRootExposes,
} from '@proto.ui/prototypes-base/slider';
import { definePrototype, tw } from '@proto.ui/core/authoring';
import { asSliderValuesRoot } from '@proto.ui/prototypes-base/slider';
export default definePrototype({
  name: 'brutalist-slider-values-root',
  setup(def) {
    asSliderValuesRoot();
    const { orientation } = def.props.define({
      orientation: {
        type: 'enum',
        options: ['horizontal', 'vertical'] as const,
        default: 'horizontal',
        empty: 'fallback',
      },
    });
    def.rule({
      when: () => true,
      style: tw('flex min-w-0 items-center gap-3 font-sans font-medium text-foreground'),
    });
    def.rule({
      when: (w) => w.get(orientation) !== 'vertical',
      style: tw('w-full flex-wrap'),
    });
    def.rule({
      when: (w) => w.get(orientation) === 'vertical',
      style: tw('h-full w-auto flex-col flex-nowrap min-h-40'),
    });
    return (r) => r.slot();
  },
}) as Prototype<SliderValuesRootProps, SliderValuesRootExposes>;
