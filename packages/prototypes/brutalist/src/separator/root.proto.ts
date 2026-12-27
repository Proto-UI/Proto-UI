import { definePrototype, tw } from '@proto.ui/core/authoring';
import { asSeparatorRoot } from '@proto.ui/prototypes-base/separator/proto';

export const BrutalistSeparatorRoot = definePrototype({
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
  name: 'brutalist-separator-root',
  setup(def) {
    // P-BRUTALIST-SEPARATOR-BASE-INHERITANCE
    // Keep Base orientation, decorative, and accessibility semantics, then style
    // from the same canonical state exposed to the web projection.
    const { orientation } = asSeparatorRoot();
    // P-BRUTALIST-SEPARATOR-VISUAL-GRAMMAR
    def.rule({
      when: () => true,
      style: tw('block shrink-0 bg-foreground'),
    });
    // P-BRUTALIST-SEPARATOR-DYNAMIC-GEOMETRY
    def.rule({
      when: (read) => read.get(orientation) === 'horizontal',
      style: tw('h-[2px] w-full'),
    });
    def.rule({
      when: (read) => read.get(orientation) === 'vertical',
      style: tw('w-[2px] self-stretch'),
    });
    // P-BASE-SEPARATOR-CONTENTLESS: contentless renderer so authored
    // descendants can never be hidden by decorative semantics.
    return () => null;
  },
});

export default BrutalistSeparatorRoot;
