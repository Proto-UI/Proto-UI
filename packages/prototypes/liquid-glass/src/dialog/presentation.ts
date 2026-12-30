import { defineHook, tw, type State } from '@proto.ui/core';
import type { asDialogContent } from '@proto.ui/prototypes-base/dialog';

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

type PanelPhase = ReturnType<typeof asDialogContent>['asTransition']['transitionState'];

export const usePanelMotion = defineHook<
  {},
  {},
  {},
  { open: State<boolean>; phase: PanelPhase; enter: string; leave?: string }
>({
  name: 'liquid-glass-panel-motion',
  setup(def, { open, phase, enter, leave }) {
    def.rule({
      when: (w) =>
        w.all(
          w.state(open).eq(true),
          w.state(phase).eq('entering'),
          w.meta('preference.reducedMotion').eq('no-preference')
        ),
      intent: (i) => i.feedback.style.use(tw(enter)),
    });
    if (!leave) return;
    def.rule({
      when: (w) =>
        w.all(
          w.state(open).eq(false),
          w.state(phase).eq('leaving'),
          w.meta('preference.reducedMotion').eq('no-preference')
        ),
      intent: (i) => i.feedback.style.use(tw(leave)),
    });
  },
});
