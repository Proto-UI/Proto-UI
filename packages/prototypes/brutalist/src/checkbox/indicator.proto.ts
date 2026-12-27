import { definePrototype, tw, type SvgFactories, type SvgNode } from '@proto.ui/core/authoring';
import { asCheckboxIndicator } from '@proto.ui/prototypes-base/checkbox/indicator/proto';
import { BRUTALIST_FLAT_MOTION_TOKENS } from '../style';

const INDICATOR_SURFACE_TOKENS =
  'flex size-4 items-center justify-center text-main-foreground transition-none';

type GlyphKind = 'none' | 'checked' | 'indeterminate';

const GLYPHS = {
  none: (_svg: SvgFactories): readonly SvgNode[] => [],
  checked: (svg: SvgFactories): readonly SvgNode[] => [svg.path({ d: 'm20 6-11 11-5-5' })],
  indeterminate: (svg: SvgFactories): readonly SvgNode[] => [svg.path({ d: 'M5 12h14' })],
};

const checkboxIndicator = definePrototype({
  rootSurface: {
    resolution: { kind: 'host' },
    layout: {
      kind: 'explicit',
      targets: {
        react: 'flex',
        vue3: 'flex',
        vue2: 'flex',
        'web-components': 'flex',
        gpui: 'row',
        flutter: 'row',
      },
    },
  },
  name: 'brutalist-checkbox-indicator',
  setup(def) {
    const { checked, indeterminate } = asCheckboxIndicator();
    const glyph = def.derive<GlyphKind>('glyph', (read) => {
      const isIndeterminate = read.get(indeterminate);
      const isChecked = read.get(checked);
      return isIndeterminate ? 'indeterminate' : isChecked ? 'checked' : 'none';
    });

    def.rule({
      when: () => true,
      style: tw(INDICATOR_SURFACE_TOKENS),
    });
    const reducedMotion = def.meta.preference('preference.reducedMotion');
    def.rule({
      when: (read) => read.get(reducedMotion) === 'no-preference',
      style: tw(BRUTALIST_FLAT_MOTION_TOKENS),
    });
    def.rule({
      when: (read) => read.get(checked) || read.get(indeterminate),
      style: tw('opacity-100'),
    });
    def.rule({
      when: (read) => !read.get(checked) && !read.get(indeterminate),
      style: tw('opacity-0'),
    });

    return (r) => [
      r.slot(),
      r.svg.root(
        {
          viewBox: '0 0 24 24',
          'aria-hidden': 'true',
          width: '100%',
          height: '100%',
          fill: 'none',
          stroke: 'currentColor',
          strokeWidth: 2,
          strokeLinecap: 'round',
          strokeLinejoin: 'round',
        },
        GLYPHS[r.get(glyph)](r.svg)
      ),
    ];
  },
});

export default checkboxIndicator;
