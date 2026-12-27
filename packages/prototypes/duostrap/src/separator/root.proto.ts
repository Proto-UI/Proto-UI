import { definePrototype, tw } from '@proto.ui/core/authoring';
import { asSeparatorRoot } from '@proto.ui/prototypes-base/separator/proto';

// Independently expressed Duostrap design-language projection.
// The governed family extension uses a one-pixel palette border without margins;
// Base retains orientation and decorative accessibility semantics.
// Source attribution: ../../THIRD_PARTY_NOTICES.md.
export const separatorRoot = definePrototype({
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
  name: 'duostrap-separator-root',
  setup(def) {
    const { orientation } = asSeparatorRoot();
    def.rule({
      when: () => true,
      style: tw('block shrink-0 border-0 bg-border'),
    });
    def.rule({
      when: (read) => read.get(orientation) === 'horizontal',
      style: tw('w-full h-[1px]'),
    });
    def.rule({
      when: (read) => read.get(orientation) === 'vertical',
      style: tw('w-[1px] self-stretch'),
    });
    return () => null;
  },
});

export default separatorRoot;
