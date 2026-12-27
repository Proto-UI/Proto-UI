import { definePrototype, tw } from '@proto.ui/core/authoring';
import { asScrollAreaThumb } from '@proto.ui/prototypes-base/scroll-area/thumb/proto';

const MATERIAL_MODES = ['auto', 'opaque'] as const;

const scrollAreaThumb = definePrototype({
  rootSurface: {
    resolution: { kind: 'host' },
    layout: {
      kind: 'explicit',
      targets: {
        react: 'block',
        vue3: 'block',
        vue2: 'block',
        'web-components': 'block',
        gpui: 'box',
        flutter: 'box',
      },
    },
  },
  name: 'liquid-glass-scroll-area-thumb',
  setup(def) {
    const props = def.props.define({
      material: {
        type: 'enum',
        options: MATERIAL_MODES,
        default: 'auto',
        empty: 'fallback',
      },
    });
    asScrollAreaThumb();
    const reducedTransparency = def.meta.preference('preference.reducedTransparency');
    const forcedColors = def.meta.preference('preference.forcedColors');
    const contrast = def.meta.preference('preference.contrast');
    const reducedMotion = def.meta.preference('preference.reducedMotion');

    // Fill the cross-axis cleanly (host owns scrolling-axis extent and flex-grow: 0).
    // Fail-closed opaque pill upgrades via shared optical material when preferences permit.
    def.rule({
      when: () => true,
      style: tw(
        'relative h-full w-full rounded-full border border-transparent bg-muted-foreground text-background transition-shadow'
      ),
    });
    def.view.material({
      source: { kind: 'in-app-backdrop' },
    });
    def.rule({
      when: (read) => read.get(props.material) === 'auto',
      material: { intent: 'liquid-glass', variant: 'regular' },
    });
    def.rule({
      when: (read) =>
        read.get(reducedTransparency) === 'no-preference' && read.get(forcedColors) === 'none',
      style: tw('ring-1 ring-inset ring-foreground/10'),
    });
    def.rule({
      when: (read) => read.get(contrast) === 'more',
      style: tw('bg-foreground border-border'),
    });
    def.rule({
      when: (read) => read.get(forcedColors) === 'active',
      style: tw('box-border border border-current'),
    });
    def.rule({
      when: (read) => read.get(reducedMotion) === 'reduce',
      style: tw('transition-none'),
    });
    return (r) => r.slot();
  },
});

export default scrollAreaThumb;
