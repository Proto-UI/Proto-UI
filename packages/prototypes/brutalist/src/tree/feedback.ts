import { defineHook, type State } from '@proto.ui/core';
import { tw } from '@proto.ui/core/authoring';
import {
  BRUTALIST_FOCUS_TOKENS,
  BRUTALIST_MOTION_HIT_TOKENS,
  BRUTALIST_PRESS_TOKENS,
} from '../style';

// 选中样式沿用 Base 的 selected 暴露态，以保持标题字体的变体优先级。
export const useItemSelection = defineHook<{}, {}, {}, State<boolean>>({
  name: 'brutalist-tree-item-selection',
  setup(def, selected) {
    def.rule({
      when: (w) => w.state(selected).eq(true),
      intent: (i) =>
        i.feedback.style.use(
          tw('bg-main text-main-foreground border-black font-heading font-bold')
        ),
    });
  },
});

type ToggleFeedback = {
  focusVisible: State<boolean>;
  disabled: State<boolean>;
  pressed: State<boolean>;
};

// 沿用嵌套 Button 暴露的状态标识，保留焦点、禁用和按压的静态变体。
export const useToggleFeedback = defineHook<{}, {}, {}, ToggleFeedback>({
  name: 'brutalist-tree-toggle-feedback',
  setup(def, { focusVisible, disabled, pressed }) {
    def.rule({
      when: (w) => w.state(focusVisible).eq(true),
      intent: (i) =>
        i.feedback.style.use(tw(`${BRUTALIST_FOCUS_TOKENS} forced-colors-focus-outline`)),
    });
    def.rule({
      when: (w) => w.state(disabled).eq(true),
      intent: (i) => i.feedback.style.use(tw('opacity-50 cursor-default shadow-none')),
    });
    def.rule({
      when: (w) => w.all(w.state(pressed).eq(true), w.state(disabled).eq(false)),
      intent: (i) =>
        i.feedback.style.use(tw(`${BRUTALIST_PRESS_TOKENS} ${BRUTALIST_MOTION_HIT_TOKENS}`)),
    });
  },
});
