import { definePrototype, tw } from '@proto.ui/core/authoring';
import { asSeparatorRoot } from '@proto.ui/prototypes-base/separator/proto';

// Ordinary content separation, never a functional Liquid Glass surface (avoid
// glass-on-glass stacking). Base owns orientation, decorative visibility and
// semantic separator accessibility.
export const separatorRoot = definePrototype({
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
  name: 'liquid-glass-separator-root',
  setup(def) {
    const props = def.props.define({
      material: {
        type: 'enum',
        options: ['auto', 'opaque'],
        default: 'auto',
        empty: 'fallback',
      },
    });
    const { orientation } = asSeparatorRoot();
    const reducedTransparency = def.meta.preference('preference.reducedTransparency');
    const contrast = def.meta.preference('preference.contrast');
    const forcedColors = def.meta.preference('preference.forcedColors');

    // Solid opaque baseline serves both explicit material="opaque" and reduced-transparency hosts.
    def.rule({
      when: () => true,
      style: tw('block shrink-0 bg-border'),
    });

    // Vibrant translucent hairline adapts over light/dark content and inside glass sheets.
    def.rule({
      when: (read) =>
        read.get(props.material) === 'auto' &&
        read.get(reducedTransparency) === 'no-preference' &&
        read.get(contrast) === 'no-preference' &&
        read.get(forcedColors) === 'none',
      style: tw('bg-foreground/20'),
    });

    // Elevate contrast when the user requests increased contrast or forced colors.
    def.rule({
      when: (read) => read.get(contrast) === 'more' || read.get(forcedColors) === 'active',
      style: tw('bg-muted-foreground'),
    });

    def.rule({
      when: (read) => read.get(orientation) === 'horizontal',
      style: tw('h-px w-full'),
    });
    def.rule({
      when: (read) => read.get(orientation) === 'vertical',
      style: tw('w-px self-stretch'),
    });

    // Preserve contentless rendering: decorative semantics cannot hide children.
    return () => null;
  },
});

export default separatorRoot;
