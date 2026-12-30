import { defineHook, tw, type State } from '@proto.ui/core';
import type { SliderValuesPartProps } from '@proto.ui/prototypes-base/slider';

export const fieldThumbPlacement = {
  horizontal: tw('top-1/2'),
  ltr: tw('left-[calc(var(--pui-display-percentage)*1%)]'),
  vertical: tw(
    'left-1/2 top-auto bottom-[calc(var(--pui-display-percentage)*1%)] translate-y-1/2'
  ),
  rtl: tw('left-auto right-[calc(var(--pui-display-percentage)*1%)] translate-x-1/2'),
};

export const valuesThumbPlacement = {
  horizontal: tw('top-1/2'),
  ltr: tw('left-[calc(var(--pui-percentage)*1%)]'),
  vertical: tw('left-1/2 top-auto bottom-[calc(var(--pui-percentage)*1%)] translate-y-1/2'),
  rtl: tw('left-auto right-[calc(var(--pui-percentage)*1%)] translate-x-1/2'),
};

export const valuesIndicatorPlacement = {
  horizontal: tw('top-0'),
  ltr: tw('left-[calc(var(--pui-start-percentage)*1%)]'),
  vertical: tw(
    'left-0 top-auto bottom-[calc(var(--pui-start-percentage)*1%)] h-[calc(var(--pui-extent)*1%)] w-full'
  ),
  rtl: tw('left-auto right-[calc(var(--pui-start-percentage)*1%)]'),
};

type Placement = typeof fieldThumbPlacement & {
  orientation: State<string>;
  direction: State<string>;
};

// 方向定位需绑定 Base 暴露的原始状态，才能让适配器生成稳定的方向变体。
// 通过视图快照中转会丢失暴露名，并让互斥方向的定位样式在更新时竞争。
export const useSliderPlacement = defineHook<SliderValuesPartProps, {}, {}, Placement>({
  name: 'brutalist-slider-placement',
  setup(def, { orientation, direction, horizontal, ltr, rtl, vertical }) {
    def.rule({
      when: (w) => w.state(orientation).eq('horizontal'),
      intent: (i) => i.feedback.style.use(horizontal),
    });
    def.rule({
      when: (w) => w.all(w.state(direction).eq('ltr'), w.state(orientation).eq('horizontal')),
      intent: (i) => i.feedback.style.use(ltr),
    });
    def.rule({
      when: (w) => w.state(orientation).eq('vertical'),
      intent: (i) => i.feedback.style.use(vertical),
    });
    def.rule({
      when: (w) => w.all(w.state(direction).eq('rtl'), w.state(orientation).eq('horizontal')),
      intent: (i) => i.feedback.style.use(rtl),
    });
  },
});
