import { type Prototype, useBaseVisual } from '../field/base-projection';
import { tw } from '@proto.ui/core';
import { definePrototype, tw as authoringTw } from '@proto.ui/core/authoring';
import { asRadioGroupItem } from '@proto.ui/prototypes-base/radio-group';
import {
  BRUTALIST_DISABLED_TOKENS,
  BRUTALIST_FLAT_MOTION_TOKENS,
  BRUTALIST_FOCUS_TOKENS,
} from '../style';
import type { BrutalistRadioGroupItemExposes, BrutalistRadioGroupItemProps } from './types';

// Source: neobrutalism-components radio-group.tsx@3306a802 RadioPrimitive.Root.
// The pinned item is a 16px circular 2px-bordered control; checked changes only
// the indicator dot, never the item fill or border. Dark mode switches ink and
// ring color to foreground so the dot and outline remain legible on dark surfaces.
const ITEM_SURFACE_TOKENS =
  'inline-flex aspect-square size-4 shrink-0 items-center justify-center rounded-full border-2 border-border bg-transparent text-black cursor-pointer outline-none select-none transition-none';

const prototype = definePrototype({
  name: 'brutalist-radio-group-item',
  setup(def) {
    const inherited = asRadioGroupItem();
    const state = inherited.stateHandles;
    if (typeof state === 'undefined') {
      throw new Error(
        '[brutalist-radio-group-item] asRadioGroupItem must project Item state handles.'
      );
    }
    const { disabled, focusVisible } = state;

    const motion = def.meta.preference('preference.reducedMotion');
    def.rule({ when: () => true, style: authoringTw(ITEM_SURFACE_TOKENS) });
    def.rule({
      when: (read) => read.get(motion) === 'no-preference',
      style: authoringTw(BRUTALIST_FLAT_MOTION_TOKENS),
    });
    useBaseVisual((base) => {
      // 与 Base 公开状态一样，暗色样式需要保留预设选择器。
      base.rule({
        when: (w) => w.meta('colorScheme').eq('dark'),
        intent: (i) => i.feedback.style.use(tw('border-foreground text-foreground')),
      });
      base.rule({
        when: (when) => when.state(focusVisible).eq(true),
        intent: (intent) => intent.feedback.style.use(tw(BRUTALIST_FOCUS_TOKENS)),
      });
      base.rule({
        when: (when) => when.state(disabled).eq(true),
        intent: (intent) =>
          intent.feedback.style.use(tw(`${BRUTALIST_DISABLED_TOKENS} cursor-not-allowed`)),
      });
    });
    return (r) => r.el('div', {}, [r.slot()]);
  },
});

// Base 要求必填的 value，Authoring 返回的通用原型类型不携带此约束。
export default prototype as unknown as Prototype<
  BrutalistRadioGroupItemProps,
  BrutalistRadioGroupItemExposes
>;
