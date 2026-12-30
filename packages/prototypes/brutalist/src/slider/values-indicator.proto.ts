import type { SliderValuesPartExposes } from '@proto.ui/prototypes-base/slider';
import type { SliderValuesPartProps } from '@proto.ui/prototypes-base/slider';
import { baseState } from '../transition/base-state';
import { definePrototype, tw, type Prototype } from '@proto.ui/core/authoring';
import { asSliderValuesIndicator } from '@proto.ui/prototypes-base/slider';
export default definePrototype({
  name: 'brutalist-slider-values-indicator',
  setup(def) {
    const state = asSliderValuesIndicator().stateHandles!;
    const orientation = baseState(def, 'orientation', state.orientation);
    const direction = baseState(def, 'direction', state.direction);
    def.rule({
      when: () => true,
      style: tw('pointer-events-none absolute h-full w-[calc(var(--pui-extent)*1%)] rounded-sm bg-primary'),
    });
    def.rule({
      when: (w) => w.get(orientation) === 'horizontal',
      style: tw('top-0'),
    });
    def.rule({
      when: (w) =>
        w.get(direction) === 'ltr' && w.get(orientation) === 'horizontal',
      style: tw('left-[calc(var(--pui-start-percentage)*1%)]'),
    });
    def.rule({
      when: (w) => w.get(orientation) === 'vertical',
      style: tw(
            'left-0 top-auto bottom-[calc(var(--pui-start-percentage)*1%)] h-[calc(var(--pui-extent)*1%)] w-full'
          ),
    });
    def.rule({
      when: (w) =>
        w.get(direction) === 'rtl' && w.get(orientation) === 'horizontal',
      style: tw('left-auto right-[calc(var(--pui-start-percentage)*1%)]'),
    });
    return (r) => r.slot();
  },
}) as Prototype<SliderValuesPartProps, SliderValuesPartExposes>;
