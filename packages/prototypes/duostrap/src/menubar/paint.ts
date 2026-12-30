import { defineHook, tw, type AsHookResult, type StyleHandle } from '@proto.ui/core';
import type {
  MenubarTriggerAsHookContract,
  MenubarTriggerProps,
} from '@proto.ui/prototypes-base/menubar';

// 预设收集器通过 colorScheme 规则生成 dark: 选择器，保留与触发器一致的主题来源。
export const useMenubarPalette = defineHook<{}>({
  name: 'useDuostrapMenubarPalette',
  setup(def) {
    def.rule({
      when: (w) => w.not(w.meta('colorScheme').eq('dark')),
      intent: (i) =>
        i.feedback.style.use(
          tw('border-border bg-[#f5f5f5_linear-gradient(#fff,#e6e6e6)_0_0_repeat-x] text-[#333]')
        ),
    });
    def.rule({
      when: (w) => w.meta('colorScheme').eq('dark'),
      intent: (i) =>
        i.feedback.style.use(tw('border-border bg-secondary text-secondary-foreground')),
    });
  },
});

// 配色与焦点、展开状态必须在同一条规则里求值。Base 仍返回 Core State。
export const useMenubarTriggerPaint = defineHook<
  MenubarTriggerProps,
  {},
  {},
  AsHookResult<MenubarTriggerProps, MenubarTriggerAsHookContract>
>({
  name: 'useDuostrapMenubarTriggerPaint',
  setup(def, behavior) {
    const { disabled, expanded, focused, focusVisible } = behavior.stateHandles!;
    const palette = (dark: boolean, rest: StyleHandle, focus: StyleHandle, open: StyleHandle) => {
      const closed = (hasFocus: boolean, style: StyleHandle) => {
        def.rule({
          when: (w) =>
            w.all(
              dark ? w.meta('colorScheme').eq('dark') : w.not(w.meta('colorScheme').eq('dark')),
              w.state(disabled).eq(false),
              w.state(expanded).eq(false),
              w.state(focused).eq(hasFocus)
            ),
          intent: (i) => i.feedback.style.use(style),
        });
      };
      closed(false, rest);
      closed(true, focus);
      def.rule({
        when: (w) =>
          w.all(
            dark ? w.meta('colorScheme').eq('dark') : w.not(w.meta('colorScheme').eq('dark')),
            w.state(expanded).eq(true),
            w.state(disabled).eq(false)
          ),
        intent: (i) => i.feedback.style.use(open),
      });
    };
    palette(
      false,
      tw('text-[#555]'),
      tw('bg-[#e5e5e5] text-[#333]'),
      tw('bg-[#e5e5e5] text-[#333] shadow-[inset_0_2px_4px_rgb(0_0_0/15%),0_1px_2px_rgb(0_0_0/5%)]')
    );
    palette(
      true,
      tw('text-foreground'),
      tw('bg-muted text-foreground'),
      tw('bg-primary text-primary-foreground')
    );
    def.rule({
      when: (w) => w.state(disabled).eq(true),
      intent: (i) =>
        i.feedback.style.use(tw('text-muted-foreground cursor-default pointer-events-none')),
    });
    def.rule({
      when: (w) => w.state(focusVisible).eq(true),
      intent: (i) => i.feedback.style.use(tw('ring-2 ring-inset ring-ring')),
    });
  },
});
