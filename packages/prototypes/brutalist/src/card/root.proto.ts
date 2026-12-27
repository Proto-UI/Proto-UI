import { definePrototype, tw } from '@proto.ui/core/authoring';
import { setupBrutalistCardRootVisual } from './visual';

// P-BRUTALIST-CARD-PASSIVE-BOUNDARY: child content owns semantics; composed controls own actions.
export const BrutalistCardRoot = definePrototype({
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
  name: 'brutalist-card-root',
  setup(def) {
    const { size } = setupBrutalistCardRootVisual(def);
    // P-BRUTALIST-CARD-ROOT-VISUAL
    def.rule({
      when: () => true,
      style: tw(
        'flex flex-col rounded-base border-2 border-black bg-background text-foreground font-sans font-medium shadow-[4px_4px_0_0_#000]'
      ),
    });
    def.rule({
      when: (read) => read.get(size) === 'default',
      style: tw('gap-6 py-6'),
    });
    def.rule({
      when: (read) => read.get(size) === 'sm',
      style: tw('gap-4 py-4'),
    });
    return (renderer) => renderer.slot();
  },
});

export default BrutalistCardRoot;
