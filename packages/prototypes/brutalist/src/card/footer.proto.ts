import { definePrototype, tw } from '@proto.ui/core/authoring';
import { brutalistCardHorizontalPadding, setupBrutalistCardPartVisual } from './visual';

// P-BRUTALIST-CARD-FOOTER-VISUAL: child content and composed controls retain their own semantics.
export const BrutalistCardFooter = definePrototype({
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
  name: 'brutalist-card-footer',
  setup(def) {
    const visual = setupBrutalistCardPartVisual(def);
    const { size } = visual;
    brutalistCardHorizontalPadding(def, visual);
    const props = def.props.define({
      divider: { type: 'boolean', default: false, empty: 'fallback' },
    });
    def.rule({
      when: () => true,
      style: tw('flex items-center justify-between gap-4'),
    });
    def.rule({
      when: (read) => read.get(props.divider) === true,
      style: tw('border-t-2 border-foreground'),
    });
    def.rule({
      when: (read) => read.get(props.divider) === true && read.get(size) === 'default',
      style: tw('pt-6'),
    });
    def.rule({
      when: (read) => read.get(props.divider) === true && read.get(size) === 'sm',
      style: tw('pt-4'),
    });
    return (renderer) => renderer.slot();
  },
});

export default BrutalistCardFooter;
