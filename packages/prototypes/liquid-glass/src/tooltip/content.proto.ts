import { definePrototype, tw } from '@proto.ui/core/authoring';
import { setupTooltipContent } from '@proto.ui/prototypes-base/tooltip/content/proto';
import type { TooltipContentProps as BaseTooltipContentProps } from '@proto.ui/prototypes-base/tooltip/content/proto';
import { TYPE_FINE_SMALL } from '../type-scale';

export type TooltipContentProps = BaseTooltipContentProps;

// iOS has no tooltip; Liquid Glass follows Apple's macOS tooltip directly:
// 18px high, square corners, small 11/14 text, and an opaque surface (no glass).
const tooltipContent = definePrototype({
  rootSurface: {
    resolution: { kind: 'host' },
    layout: {
      kind: 'explicit',
      targets: {
        react: 'inline-flex',
        vue3: 'inline-flex',
        vue2: 'inline-flex',
        'web-components': 'inline-flex',
        gpui: 'row',
        flutter: 'row',
      },
    },
  },
  name: 'liquid-glass-tooltip-content',
  setup(def) {
    const { open, transitionState } = setupTooltipContent(def, {
      side: 'top',
      sideOffset: 4,
      enterDuration: 150,
      leaveDuration: 100,
    });
    const reducedMotion = def.meta.preference('preference.reducedMotion');
    const contrast = def.meta.preference('preference.contrast');
    const forcedColors = def.meta.preference('preference.forcedColors');
    def.rule({
      when: () => true,
      style: tw(
        `z-50 inline-flex box-border min-h-[18px] w-fit max-w-xs items-center gap-1.5 rounded-none border border-border bg-secondary px-1.5 py-[1px] font-sans ${TYPE_FINE_SMALL} font-normal text-secondary-foreground shadow-xs text-balance`
      ),
    });
    def.rule({
      when: (read) =>
        read.get(open) &&
        read.get(transitionState) === 'entering' &&
        read.get(reducedMotion) === 'no-preference',
      style: tw('animate-in fade-in-0 duration-150'),
    });
    def.rule({
      when: (read) =>
        !read.get(open) &&
        read.get(transitionState) === 'leaving' &&
        read.get(reducedMotion) === 'no-preference',
      style: tw('animate-out fade-out-0 duration-100'),
    });
    def.rule({
      when: (read) => read.get(contrast) === 'more' || read.get(forcedColors) === 'active',
      style: tw('border-foreground shadow-none'),
    });
    def.rule({
      when: (read) => read.get(reducedMotion) === 'reduce',
      style: tw('animate-none transition-none'),
    });
    return (r) => r.slot();
  },
});

export default tooltipContent;
