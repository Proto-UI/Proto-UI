import { defineHook, tw, type State, type StyleHandle } from '@proto.ui/core';
import { tw as authoringTw, type Definition, type StyleTokens } from '@proto.ui/core/authoring';

// Base 已声明定位属性。只覆盖默认值，保留调用方的显式设置。
type Placement = { sideOffset: number; align?: 'start' };
export const useMenuPlacement = defineHook<Placement, {}, {}, Placement>({
  name: 'useDuostrapMenuPlacement',
  setup(def, defaults) {
    def.props.setDefaults(defaults);
  },
});

export function setupMenuItemInset(def: Definition, insetStyle: StyleTokens) {
  const props = def.props.define({
    inset: { type: 'boolean', empty: 'fallback', default: false },
    variant: {
      type: 'enum',
      empty: 'fallback',
      options: ['default', 'destructive'],
      default: 'default',
    },
  });
  def.rule({ when: (read) => !read.get(props.inset), style: authoringTw('pl-[20px]') });
  def.rule({ when: (read) => read.get(props.inset), style: insetStyle });
}

export const useMenuFocusPaint = defineHook<
  {},
  {},
  {},
  { disabled: State<boolean>; focusVisible: State<boolean> }
>({
  name: 'useDuostrapMenuFocusPaint',
  setup(def, { disabled, focusVisible }) {
    def.rule({
      when: (w) => w.state(disabled).eq(true),
      intent: (i) => i.feedback.style.use(tw('text-[#999] cursor-default')),
    });
    def.rule({
      when: (w) => w.state(focusVisible).eq(true),
      intent: (i) => i.feedback.style.use(tw('ring-2 ring-inset ring-ring')),
    });
  },
});

type ItemPaint = {
  disabled: State<boolean>;
  focused: State<boolean>;
  focusVisible: State<boolean>;
  active?: State<boolean>;
  hovered?: State<boolean>;
  palette: {
    destructive: StyleHandle;
    disabled: StyleHandle;
    focus: StyleHandle;
  };
};

const destructiveGradient = tw(
  'bg-[#da4f49_linear-gradient(#ee5f5b,#bd362f)_0_0_repeat-x] text-primary-foreground'
);
const disabledText = tw('text-[#999] cursor-default');
const focusRing = tw('ring-2 ring-inset ring-ring');
export const dropdownItemPalette = {
  destructive: destructiveGradient,
  disabled: disabledText,
  focus: tw('ring-2 ring-ring ring-inset'),
};
export const contextMenuItemPalette = {
  destructive: tw('bg-destructive text-primary-foreground'),
  disabled: disabledText,
  focus: focusRing,
};
export const menubarItemPalette = {
  destructive: destructiveGradient,
  disabled: tw('text-muted-foreground cursor-default pointer-events-none'),
  focus: focusRing,
};

// 旧 Base hook 借出的 State 只能用于 Core 规则。仅监听对应部件实际拥有的高亮来源。
export const useMenuItemPaint = defineHook<
  { variant?: 'default' | 'destructive' },
  {},
  {},
  ItemPaint
>({
  name: 'useDuostrapMenuItemPaint',
  setup(
    def,
    { disabled, focused, focusVisible, active, hovered, palette }
  ) {
    def.rule({
      when: (w) =>
        w.all(
          w.prop('variant').eq('destructive'),
          w.state(disabled).eq(false),
          active !== undefined ? w.t() : w.state(focused).eq(false)
        ),
      intent: (i) => i.feedback.style.use(tw('text-destructive')),
    });
    const highlight = (variant: 'default' | 'destructive', fill: StyleHandle) => {
      def.rule({
        when: (w) =>
          w.all(
            w.prop('variant').eq(variant),
            w.state(disabled).eq(false),
            w.any(
              w.state(focused).eq(true),
              active !== undefined ? w.state(active).eq(true) : w.f(),
              hovered !== undefined ? w.state(hovered).eq(true) : w.f()
            )
          ),
        intent: (i) => i.feedback.style.use(fill),
      });
    };
    highlight('default', tw('bg-[linear-gradient(#08c,#0077b3)] text-primary-foreground'));
    highlight('destructive', palette.destructive);
    def.rule({
      when: (w) => w.state(disabled).eq(true),
      intent: (i) => i.feedback.style.use(palette.disabled),
    });
    def.rule({
      when: (w) => w.state(focusVisible).eq(true),
      intent: (i) => i.feedback.style.use(palette.focus),
    });
  },
});
