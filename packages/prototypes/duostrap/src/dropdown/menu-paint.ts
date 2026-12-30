import { defineHook, type State } from '@proto.ui/core';
import { tw, type Definition } from '@proto.ui/core/authoring';

// Base 已声明定位属性。只覆盖默认值，保留调用方的显式设置。
type Placement = { sideOffset: number; align?: 'start' };
export const useMenuPlacement = defineHook<Placement, {}, {}, Placement>({
  name: 'useDuostrapMenuPlacement',
  setup(def, defaults) {
    def.props.setDefaults(defaults);
  },
});

export function setupMenuItemInset(def: Definition, insetStyle: ReturnType<typeof tw>) {
  const props = def.props.define({
    inset: { type: 'boolean', empty: 'fallback', default: false },
    variant: {
      type: 'enum',
      empty: 'fallback',
      options: ['default', 'destructive'],
      default: 'default',
    },
  });
  def.rule({ when: (read) => !read.get(props.inset), style: tw('pl-[20px]') });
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
  destructive: ReturnType<typeof tw>;
  disabledStyle: ReturnType<typeof tw>;
  focusStyle: ReturnType<typeof tw>;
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
    { disabled, focused, focusVisible, active, hovered, destructive, disabledStyle, focusStyle }
  ) {
    def.rule({
      when: (w) =>
        w.all(
          w.prop('variant').eq('destructive'),
          w.state(disabled).eq(false),
          active ? w.t() : w.state(focused).eq(false)
        ),
      intent: (i) => i.feedback.style.use(tw('text-destructive')),
    });
    for (const [variant, fill] of [
      ['default', tw('bg-[linear-gradient(#08c,#0077b3)] text-primary-foreground')],
      ['destructive', destructive],
    ] as const) {
      def.rule({
        when: (w) =>
          w.all(
            w.prop('variant').eq(variant),
            w.state(disabled).eq(false),
            w.any(
              w.state(focused).eq(true),
              active ? w.state(active).eq(true) : w.f(),
              hovered ? w.state(hovered).eq(true) : w.f()
            )
          ),
        intent: (i) => i.feedback.style.use(fill),
      });
    }
    def.rule({
      when: (w) => w.state(disabled).eq(true),
      intent: (i) => i.feedback.style.use(disabledStyle),
    });
    def.rule({
      when: (w) => w.state(focusVisible).eq(true),
      intent: (i) => i.feedback.style.use(focusStyle),
    });
  },
});
