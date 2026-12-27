import { asAccessible, definePrototype, tw } from '@proto.ui/core/authoring';

export const BrutalistSkeletonRoot = definePrototype({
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
  name: 'brutalist-skeleton-root',
  setup(def) {
    const accessible = asAccessible();
    // P-BRUTALIST-SKELETON-DIRECT-OWNERSHIP, P-BRUTALIST-SKELETON-VISUAL-ONLY
    accessible.tree({ hidden: true });
    // P-BRUTALIST-SKELETON-CONSUMER-SIZE — the consuming composition owns dimensions.
    // P-BRUTALIST-SKELETON-VISUAL-GRAMMAR
    def.rule({
      when: () => true,
      style: tw('block rounded-base border-2 border-black bg-secondary-background'),
    });
    return () => null;
  },
});

export default BrutalistSkeletonRoot;
