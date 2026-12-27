import { definePrototype, tw, type SvgFactories, type SvgNode } from '@proto.ui/core/authoring';
import { asCheckboxIndicator } from '@proto.ui/prototypes-base/checkbox/indicator/proto';

type GlyphKind = 'none' | 'checked' | 'indeterminate';

const GLYPHS = {
  none: (_svg: SvgFactories): readonly SvgNode[] => [],
  checked: (svg: SvgFactories): readonly SvgNode[] => [svg.path({ d: 'M5 12L10 17L19 7' })],
  indeterminate: (svg: SvgFactories): readonly SvgNode[] => [svg.path({ d: 'M5 12H19' })],
};

// Independently expressed Duostrap design-language projection.
// Base retains all semantics; source attribution: ../../THIRD_PARTY_NOTICES.md.
// Custom parts and glyph; not the upstream browser-native checkbox skin.
const checkboxIndicator = definePrototype({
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
  name: 'duostrap-checkbox-indicator',
  setup(def) {
    const { checked, indeterminate } = asCheckboxIndicator();
    const glyph = def.derive<GlyphKind>('glyph', (read) => {
      const isIndeterminate = read.get(indeterminate);
      const isChecked = read.get(checked);
      return isIndeterminate ? 'indeterminate' : isChecked ? 'checked' : 'none';
    });

    def.rule({
      when: () => true,
      style: tw('inline-flex w-3 h-3 items-center justify-center text-current pointer-events-none'),
    });

    return (r) =>
      r.el('div', {}, [
        r.slot(),
        r.svg.root(
          {
            viewBox: '0 0 24 24',
            'aria-hidden': 'true',
            width: '100%',
            height: '100%',
            fill: 'none',
            stroke: 'currentColor',
            strokeWidth: 2.5,
            strokeLinecap: 'round',
            strokeLinejoin: 'round',
          },
          GLYPHS[r.get(glyph)](r.svg)
        ),
      ]);
  },
});

export default checkboxIndicator;
