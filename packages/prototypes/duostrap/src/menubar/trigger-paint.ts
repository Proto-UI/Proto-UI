import { defineHook } from '@proto.ui/core';
import { tw } from '@proto.ui/core/authoring';
import type { asMenubarTrigger, MenubarTriggerProps } from '@proto.ui/prototypes-base/menubar';

// 配色与焦点、展开状态必须在同一条规则里求值。Base 仍返回 Core State。
export const useMenubarTriggerPaint = defineHook<
  MenubarTriggerProps,
  {},
  {},
  ReturnType<typeof asMenubarTrigger>
>({
  name: 'useDuostrapMenubarTriggerPaint',
  setup(def, behavior) {
    const { disabled, expanded, focused, focusVisible } = behavior.stateHandles!;
    for (const [dark, rest, focus, open] of [
      [
        false,
        tw('text-[#555]'),
        tw('bg-[#e5e5e5] text-[#333]'),
        tw(
          'bg-[#e5e5e5] text-[#333] shadow-[inset_0_2px_4px_rgb(0_0_0/15%),0_1px_2px_rgb(0_0_0/5%)]'
        ),
      ],
      [
        true,
        tw('text-foreground'),
        tw('bg-muted text-foreground'),
        tw('bg-primary text-primary-foreground'),
      ],
    ] as const) {
      for (const [hasFocus, style] of [
        [false, rest],
        [true, focus],
      ] as const) {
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
      }
      def.rule({
        when: (w) =>
          w.all(
            dark ? w.meta('colorScheme').eq('dark') : w.not(w.meta('colorScheme').eq('dark')),
            w.state(expanded).eq(true),
            w.state(disabled).eq(false)
          ),
        intent: (i) => i.feedback.style.use(open),
      });
    }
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
