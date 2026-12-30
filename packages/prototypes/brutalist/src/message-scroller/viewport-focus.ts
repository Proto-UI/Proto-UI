import { defineHook } from '@proto.ui/core';
import { tw } from '@proto.ui/core/authoring';
import { asFocusable } from '@proto.ui/hooks';

// 读取 Scroll Area 已配置的焦点句柄，让适配器沿用暴露态的焦点变体。
export const useViewportFocus = defineHook({
  name: 'brutalist-scroll-viewport-focus',
  setup(def) {
    const { focusVisible } = asFocusable();
    def.rule({
      when: (w) => w.state(focusVisible).eq(true),
      intent: (i) =>
        i.feedback.style.use(
          tw('outline-none ring-2 ring-ring ring-inset forced-colors-focus-outline')
        ),
    });
  },
});
