import { definePrototype, tw } from '@proto.ui/core/authoring';
import { setupTooltipContent } from '@proto.ui/prototypes-base/tooltip/content/proto';

// Upstream .tooltip-inner: max-width 200px, 8px padding, @tooltipColor #fff text on
// @tooltipBackground #000, centered, @baseBorderRadius 4px; the .tooltip wrapper adds
// font-size 11px / line-height 1.4 and .in opacity .8 via the shared .fade
// transition(opacity .15s linear). line-height 1.4 is written as its exact computed
// 15.4px because the finite typography vocabulary accepts px lengths only
// (twbs/bootstrap@b4c4072 less/tooltip.less,
// less/component-animations.less, less/variables.less). The 0 -> 0.8 opacity path rides
// the 150ms fade rules below; the directional .tooltip-arrow has no Base part and is
// reported as a documented anatomy gap rather than invented markup.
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
  name: 'duostrap-tooltip-content',
  setup(def) {
    const { transitionState } = setupTooltipContent(def, {
      side: 'top',
      sideOffset: 4,
      enterDuration: 150,
      leaveDuration: 150,
    });
    const reducedMotion = def.meta.preference('preference.reducedMotion');
    def.rule({
      when: () => true,
      style: tw(
        'z-50 inline-flex w-fit max-w-[200px] items-center gap-1.5 p-[8px] text-center font-sans text-[11px] leading-[15.4px] text-white bg-black rounded-[4px] whitespace-normal opacity-80'
      ),
    });
    def.rule({
      when: (read) =>
        read.get(transitionState) === 'entering' && read.get(reducedMotion) === 'no-preference',
      style: tw('animate-in fade-in-0 duration-150 ease-linear'),
    });
    def.rule({
      when: (read) =>
        read.get(transitionState) === 'leaving' && read.get(reducedMotion) === 'no-preference',
      style: tw('animate-out fade-out-0 duration-150 ease-linear'),
    });
    def.rule({
      when: (read) => read.get(reducedMotion) === 'reduce',
      style: tw('transition-none'),
    });
    return (r) => r.slot();
  },
});

export default tooltipContent;
