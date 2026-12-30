import { defineHook, tw, type State } from '@proto.ui/core';
import type {
  StyledMenuItemProps,
  StyledMenuItemStates,
} from '@proto.ui/prototypes-base/menu-primitives/styled';
import { COMMAND_BLOCKED, COMMAND_FOCUS_INSET } from '../interactive-surface';
import { setupMenuRow } from '../menu-row';
import { MENU_ROW_ACTIVE } from '../overlay-surface';

// 与 CheckboxItem、RadioItem、SubTrigger 共用行样式和 Base 的焦点、按压状态。
export const useMenuRow = defineHook<
  StyledMenuItemProps,
  Record<string, unknown>,
  {},
  StyledMenuItemStates
>({
  name: 'liquid-glass-menu-row',
  setup(def, { disabled, focused, focusVisible, hovered, pressed }) {
    setupMenuRow(def, { disabled, focused, focusVisible, hovered, pressed }, false);
  },
});

type MenuTriggerPaint = {
  disabled: State<boolean>;
  focusVisible: State<boolean>;
  disabledStyle: string;
  active?: { focused: State<boolean>; expanded: State<boolean> };
};

export const useMenuTriggerPaint = defineHook<{}, {}, {}, MenuTriggerPaint>({
  name: 'liquid-glass-menu-trigger-paint',
  setup(def, { disabled, focusVisible, disabledStyle, active }) {
    if (active) {
      def.rule({
        when: (w) =>
          w.all(
            w.state(disabled).eq(false),
            w.any(w.state(active.focused).eq(true), w.state(active.expanded).eq(true))
          ),
        intent: (i) => i.feedback.style.use(tw(MENU_ROW_ACTIVE)),
      });
    }
    def.rule({
      when: (w) => w.state(disabled).eq(true),
      intent: (i) => i.feedback.style.use(tw(COMMAND_BLOCKED, disabledStyle)),
    });
    def.rule({
      when: (w) => w.state(focusVisible).eq(true),
      intent: (i) => i.feedback.style.use(tw(COMMAND_FOCUS_INSET)),
    });
  },
});
