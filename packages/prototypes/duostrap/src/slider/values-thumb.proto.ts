import { definePrototype, type Prototype } from '@proto.ui/core/authoring';
import {
  asSliderValuesThumb,
  type SliderValuesPartProps,
  type SliderValuesThumbExposes,
} from '@proto.ui/prototypes-base/slider';
import { useSliderValuesThumbPaint } from './values-paint';

// Bounded extension, not an upstream range-input recipe: .btn's 4px
// corners, neutral border/fill and inset-light/drop shadow vocabulary.
const VALUES_THUMB_BASE =
  'absolute left-[calc(var(--pui-percentage)*1%)] top-1/2 block size-[20px] -translate-x-1/2 -translate-y-1/2 rounded-[4px] border border-border bg-[#f5f5f5_linear-gradient(#fff,#e6e6e6)_0_0_repeat-x] text-[#333] shadow-[inset_0_1px_0_rgb(255_255_255/20%),0_1px_2px_rgb(0_0_0/5%)] cursor-pointer outline-none select-none';

export default definePrototype({
  name: 'duostrap-slider-values-thumb',
  setup() {
    const inherited = asSliderValuesThumb();
    const state = inherited.stateHandles!;
    useSliderValuesThumbPaint({
      base: VALUES_THUMB_BASE,
      hovered: state.hovered,
      dragging: state.dragging,
      focusVisible: state.focusVisible,
      disabled: state.disabled,
      orientation: state.orientation,
      direction: state.direction,
    });
    return (r) => r.slot();
  },
}) as unknown as Prototype<SliderValuesPartProps, SliderValuesThumbExposes>;
