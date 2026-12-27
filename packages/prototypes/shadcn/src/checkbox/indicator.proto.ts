import { definePrototype, tw, type SvgFactories, type SvgNode } from '@proto.ui/core/authoring';
import { asCheckboxIndicator } from '@proto.ui/prototypes-base/checkbox/indicator/proto';

const INDICATOR_TOKENS = 'flex size-3.5 items-center justify-center transition-none';

type GlyphKind = 'none' | 'checked' | 'indeterminate';

/** Mixed reads before checked, so a checkbox that is both never paints a tick. */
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
  name: 'shadcn-checkbox-indicator',
  setup(def) {
    // P-SHADCN-CHECKBOX-INDICATOR-BASE-INHERITANCE,
    // P-SHADCN-CHECKBOX-INDICATOR-CURRENT-BASE-DEVIATIONS,
    // P-SHADCN-CHECKBOX-INDICATOR-CONTEXT-DERIVED
    const { checked, indeterminate } = asCheckboxIndicator();
    // P-SHADCN-CHECKBOX-INDICATOR-GLYPH-SELECTION
    const glyph = def.derive<GlyphKind>('glyph', (read) => {
      const isIndeterminate = read.get(indeterminate);
      const isChecked = read.get(checked);
      return isIndeterminate ? 'indeterminate' : isChecked ? 'checked' : 'none';
    });

    // P-SHADCN-CHECKBOX-INDICATOR-CURRENT-VISUAL-SURFACE
    def.rule({
      when: () => true,
      style: tw(INDICATOR_TOKENS),
    });

    return (r) => [
      r.slot(),
      r.svg.root(
        {
          viewBox: '0 0 24 24',
          // The Root already carries the checkbox role and its checked state, so the
          // glyph would only add an unnamed node to the accessibility tree.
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

/**
 * P-SHADCN-CHECKBOX-INDICATOR-DIRECT-ENTRY exposes the current anatomy part.
 * P-SHADCN-CHECKBOX-INDICATOR-COMPATIBILITY-SUBSET keeps the upstream composition
 * and token differences outside the passing claim.
 */

export default checkboxIndicator;
