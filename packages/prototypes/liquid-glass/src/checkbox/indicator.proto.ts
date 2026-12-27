import { definePrototype, tw, type SvgFactories, type SvgNode } from '@proto.ui/core/authoring';
import { asCheckboxIndicator } from '@proto.ui/prototypes-base/checkbox/indicator/proto';
import { CHECK_MARK, MIXED_MARK } from '../choice-paint';

type GlyphKind = 'none' | 'checked' | 'indeterminate';

const GLYPHS = {
  none: (_svg: SvgFactories): readonly SvgNode[] => [],
  checked: (svg: SvgFactories): readonly SvgNode[] => [svg.path({ d: CHECK_MARK })],
  indeterminate: (svg: SvgFactories): readonly SvgNode[] => [svg.path({ d: MIXED_MARK })],
};

// Passive indicator: it renders the Root-published checked/mixed marks only.
// No material owner, focus target, event target or accessibility control.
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
  name: 'liquid-glass-checkbox-indicator',
  setup(def) {
    const { checked, indeterminate } = asCheckboxIndicator();
    const glyph = def.derive<GlyphKind>('glyph', (read) => {
      const isIndeterminate = read.get(indeterminate);
      const isChecked = read.get(checked);
      return isIndeterminate ? 'indeterminate' : isChecked ? 'checked' : 'none';
    });

    // currentColor inherits the Root's state-owned foreground (primary-foreground
    // while filled), so the mark stays readable in every governed state pair.
    def.rule({
      when: () => true,
      style: tw('flex size-[16px] shrink-0 items-center justify-center'),
    });

    return (r) => [
      r.slot(),
      r.svg.root(
        {
          viewBox: '0 0 16 16',
          width: 16,
          height: 16,
          'aria-hidden': 'true',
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
