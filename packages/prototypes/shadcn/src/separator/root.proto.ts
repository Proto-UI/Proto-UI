import { definePrototype, tw } from '@proto.ui/core/authoring';
import { asSeparatorRoot } from '@proto.ui/prototypes-base/separator/proto';
import { setupShadcnStyleSelection04 } from '../style-scope/authoring';

const ROOT_BASE_TOKENS = 'block shrink-0 bg-border';

const separatorRoot = definePrototype({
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
  name: 'shadcn-separator-root',
  setup(def) {
    // P-SHADCN-SEPARATOR-BASE-INHERITANCE,
    // P-SHADCN-SEPARATOR-CURRENT-BASE-DEVIATIONS
    const { orientation } = asSeparatorRoot();
    const style = setupShadcnStyleSelection04(def, 'new-york-v4');

    // P-SHADCN-SEPARATOR-CURRENT-VISUAL-SURFACE
    def.rule({
      when: () => true,
      style: tw(ROOT_BASE_TOKENS),
    });

    // P-SHADCN-SEPARATOR-STATE-DRIVEN-GEOMETRY
    def.rule({
      when: (read) => read.get(orientation) === 'horizontal',
      style: tw('h-px w-full'),
    });

    def.rule({
      when: (read) => read.get(orientation) === 'vertical' && read.get(style) === 'new-york-v4',
      style: tw('h-full w-px'),
    });
    def.rule({
      when: (read) => read.get(orientation) === 'vertical' && read.get(style) !== 'new-york-v4',
      style: tw('w-px self-stretch'),
    });

    // P-SHADCN-SEPARATOR-CONTENTLESS: contentless renderer so authored
    // descendants can never be hidden by decorative semantics.
    return () => null;
  },
});

/**
 * P-SHADCN-SEPARATOR-DIRECT-ENTRY exposes the current Root projection.
 * P-SHADCN-SEPARATOR-COMPATIBILITY-SUBSET centralizes every upstream difference;
 * P-SHADCN-SEPARATOR-AS-CHILD-OMISSION is intentional under D-AS-CHILD-OMISSION-0001,
 * while data-slot, className and native prop forwarding remain parity gaps.
 */

export default separatorRoot;
