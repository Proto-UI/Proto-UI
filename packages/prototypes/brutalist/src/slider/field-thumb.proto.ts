import type { SliderFieldThumbExposes } from '@proto.ui/prototypes-base/slider';
import type { SliderPartProps } from '@proto.ui/prototypes-base/slider';
import { useSliderPlacement } from './placement';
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
      horizontal: tw('top-1/2'),
      ltr: tw('left-[calc(var(--pui-display-percentage)*1%)]'),
      vertical: tw(
        'left-1/2 top-auto bottom-[calc(var(--pui-display-percentage)*1%)] translate-y-1/2'
      ),
      rtl: tw('left-auto right-[calc(var(--pui-display-percentage)*1%)] translate-x-1/2'),
    });
    return (r) => r.slot();
  },
}) as Prototype<SliderPartProps, SliderFieldThumbExposes>;
