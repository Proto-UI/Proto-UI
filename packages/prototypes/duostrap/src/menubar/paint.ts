import { defineHook, tw, type AsHookResult } from '@proto.ui/core';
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
    const disabled = behavior.getState!('disabled')!;
    const expanded = behavior.getState!('expanded')!;
    const focused = behavior.getState!('focused')!;
    const focusVisible = behavior.getState!('focusVisible')!;
    def.rule({
      when: (w) =>
        w.all(
          w.not(w.meta('colorScheme').eq('dark')),
          w.state(disabled).eq(false),
          w.state(expanded).eq(false),
          w.state(focused).eq(false)
        ),
      intent: (i) => i.feedback.style.use(tw('text-[#555]')),
    });
    def.rule({
      when: (w) =>
        w.all(
          w.meta('colorScheme').eq('dark'),
          w.state(disabled).eq(false),
          w.state(expanded).eq(false),
          w.state(focused).eq(false)
        ),
      intent: (i) => i.feedback.style.use(tw('text-foreground')),
    });
    def.rule({
      when: (w) =>
        w.all(
          w.not(w.meta('colorScheme').eq('dark')),
          w.state(disabled).eq(false),
          w.state(expanded).eq(false),
          w.state(focused).eq(true)
        ),
      intent: (i) => i.feedback.style.use(tw('bg-[#e5e5e5] text-[#333]')),
    });
    def.rule({
      when: (w) =>
        w.all(
          w.meta('colorScheme').eq('dark'),
          w.state(disabled).eq(false),
          w.state(expanded).eq(false),
          w.state(focused).eq(true)
        ),
      intent: (i) => i.feedback.style.use(tw('bg-muted text-foreground')),
    });
    def.rule({
      when: (w) =>
        w.all(
          w.not(w.meta('colorScheme').eq('dark')),
          w.state(expanded).eq(true),
          w.state(disabled).eq(false)
        ),
      intent: (i) =>
        i.feedback.style.use(
          tw(
            'bg-[#e5e5e5] text-[#333] shadow-[inset_0_2px_4px_rgb(0_0_0/15%),0_1px_2px_rgb(0_0_0/5%)]'
          )
        ),
    });
    def.rule({
      when: (w) =>
        w.all(
          w.meta('colorScheme').eq('dark'),
          w.state(expanded).eq(true),
          w.state(disabled).eq(false)
        ),
      intent: (i) => i.feedback.style.use(tw('bg-primary text-primary-foreground')),
    });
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
