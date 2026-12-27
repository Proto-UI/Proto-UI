import { definePrototype, tw } from '@proto.ui/core/authoring';
import { setupTooltipContent } from '@proto.ui/prototypes-base/tooltip/content/proto';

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
  name: 'brutalist-tooltip-content',
  setup(def) {
    const { open } = setupTooltipContent(def, {
      side: 'top',
      sideOffset: 4,
      enterDuration: 150,
      leaveDuration: 100,
    });
    const reducedMotion = def.meta.preference('preference.reducedMotion');
    def.rule({
      when: () => true,
      style: tw(
        'z-50 inline-flex w-fit max-w-80 items-center gap-1.5 rounded-base border-2 border-black bg-secondary-background px-3 py-1.5 font-sans font-medium text-sm text-foreground text-balance transition-none'
      ),
    });
    def.rule({
      when: (read) => read.get(open) && read.get(reducedMotion) !== 'reduce',
      style: tw('animate-in fade-in-0 zoom-in-95 duration-150'),
    });
    def.rule({
      when: (read) => !read.get(open) && read.get(reducedMotion) !== 'reduce',
      style: tw('animate-out fade-out-0 zoom-out-95 duration-100'),
    });
    def.rule({
      when: (read) => read.get(reducedMotion) === 'reduce',
      style: tw('animate-none transition-none'),
    });
    return (r) => r.slot();
  },
});

export default tooltipContent;
