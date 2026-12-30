import { defineHook, type State } from '@proto.ui/core';
import type { StyleTokens } from '@proto.ui/core/authoring';
import type { SliderValuesPartProps } from '@proto.ui/prototypes-base/slider';

type Placement = {
  orientation: State<string>;
  direction: State<string>;
  horizontal: StyleTokens;
  ltr: StyleTokens;
  rtl: StyleTokens;
  vertical: StyleTokens;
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
