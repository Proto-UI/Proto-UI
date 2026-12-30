import { defineHook, type State } from '@proto.ui/core';
import type { StyleTokens } from '@proto.ui/core/authoring';
import type { TransitionState } from '@proto.ui/prototypes-base/transition';

// Base 仍提供 Core 借用状态。直接订阅同一个打开状态和过渡阶段，避免另建计时器。
export const useGlassWhile = defineHook<{ material?: 'auto' | 'opaque' }, {}, {}, State<boolean>>({
  name: 'liquid-glass-panel-material',
  setup(def, visible) {
    def.rule({
      when: (w) => w.all(w.state(visible).eq(true), w.prop('material').eq('auto')),
      intent: (i) => i.feedback.material.use({ intent: 'liquid-glass' }),
    });
  },
});

type PanelMotion = {
  open: State<boolean>;
  phase: State<TransitionState>;
  enter: StyleTokens;
  leave?: StyleTokens;
};

export const usePanelMotion = defineHook<{}, {}, {}, PanelMotion>({
  name: 'liquid-glass-panel-motion',
  setup(def, { open, phase, enter, leave }) {
    def.rule({
      when: (w) =>
        w.all(
          w.state(open).eq(true),
          w.state(phase).eq('entering'),
          w.meta('preference.reducedMotion').eq('no-preference')
        ),
      intent: (i) => i.feedback.style.use(enter),
    });
    if (!leave) return;
    def.rule({
      when: (w) =>
        w.all(
          w.state(open).eq(false),
          w.state(phase).eq('leaving'),
          w.meta('preference.reducedMotion').eq('no-preference')
        ),
      intent: (i) => i.feedback.style.use(leave),
    });
  },
});
