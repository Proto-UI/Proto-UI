import {
  definePrototype,
  tw,
  type SvgFactories,
  type SvgNode,
} from '@proto.ui/core/authoring';
import { asCheckboxIndicator } from '@proto.ui/prototypes-base/checkbox/indicator/proto';

type GlyphKind = 'none' | 'checked' | 'indeterminate';

// The 16-unit viewport holds centered 9x8 and 6x2 round-stroke bounds derived
// from the @2x HIG illustrations.
const GLYPHS = {
  none: (_svg: SvgFactories): readonly SvgNode[] => [],
  checked: (svg: SvgFactories): readonly SvgNode[] => [svg.path({ d: 'M4.5 8 7 11 11.5 5' })],
  indeterminate: (svg: SvgFactories): readonly SvgNode[] => [svg.path({ d: 'M6 8h4' })],
};

// Passive indicator: it renders the Root-published checked/mixed marks only.
// No material owner, focus target, event target or accessibility control.
const checkboxIndicator = definePrototype({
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

    return (r) =>
      r.el('div', {}, [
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
      ]);
  },
});

export default checkboxIndicator;
