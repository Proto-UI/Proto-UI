import { definePrototype, tw } from '@proto.ui/core';
import {
  asTooltipContent,
  type TooltipContentProps as BaseTooltipContentProps,
  type TooltipContentExposes,
} from '@proto.ui/prototypes-base/tooltip';
import { TYPE_FINE_SMALL } from '../type-scale';

export type TooltipContentProps = BaseTooltipContentProps;

// iOS has no tooltip; Liquid Glass follows Apple's macOS tooltip directly:
// 18px high, square corners, small 11/14 text, and an opaque surface (no glass).
export default definePrototype<TooltipContentProps, TooltipContentExposes>({
  name: 'liquid-glass-tooltip-content',
  setup(def) {
    const behavior = asTooltipContent();
    const { open } = behavior.stateHandles;
    def.feedback.style.use(
      tw(
        `z-50 inline-flex box-border min-h-[18px] w-fit max-w-xs items-center gap-1.5 rounded-none border border-border bg-secondary px-1.5 py-[1px] font-sans ${TYPE_FINE_SMALL} font-normal text-secondary-foreground shadow-xs text-balance`
      )
    );
    behavior.asTransition.configure({ enterDuration: 150, leaveDuration: 100 });
    def.rule({
      when: (w) =>
        w.all(
          w.state(open).eq(true),
          w.state(behavior.asTransition.transitionState).eq('entering'),
          w.meta('preference.reducedMotion').eq('no-preference')
        ),
      intent: (i) => i.feedback.style.use(tw('animate-in fade-in-0 duration-150')),
    });
    def.rule({
      when: (w) =>
        w.all(
          w.state(open).eq(false),
          w.state(behavior.asTransition.transitionState).eq('leaving'),
          w.meta('preference.reducedMotion').eq('no-preference')
        ),
      intent: (i) => i.feedback.style.use(tw('animate-out fade-out-0 duration-100')),
    });
    def.rule({
      when: (w) =>
        w.any(
          w.meta('preference.contrast').eq('more'),
          w.meta('preference.forcedColors').eq('active')
        ),
      intent: (i) => i.feedback.style.use(tw('border-foreground shadow-none')),
    });
    def.rule({
      when: (w) => w.meta('preference.reducedMotion').eq('reduce'),
      intent: (i) => i.feedback.style.use(tw('animate-none transition-none')),
    });
    return (renderer) => [renderer.r.slot()];
  },
});
