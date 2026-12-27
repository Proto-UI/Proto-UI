import { definePrototype, tw } from '@proto.ui/core/authoring';
import { asImageRoot } from '@proto.ui/prototypes-base/image/proto';

// Source: neobrutalism-components@3306a802. The pinned collection has no
// standalone image component; ImageCard (image-card.tsx) is its only authored
// framed image surface, wearing `rounded-base border-2 border-border ...
// shadow-shadow`. This layer projects that framed-photo grammar onto the
// host-owned image target under the family's Card physical mapping
// (border-black, 4px/4px solid offset shadow in light mode, and theme
// foreground border/shadow in dark mode so the frame remains crisp on dark
// canvases). Sizing stays consumer-owned: `block max-w-full h-auto` mirrors
// sibling family framing while width, height and fit remain author inputs.
// The image is passive — it paints no interaction, loading or error chrome of
// its own; loadingStatus stays a Base-exposed fact for consumers.
const IMAGE_SURFACE_TOKENS =
  'block max-w-full h-auto rounded-base border-2 border-black shadow-[4px_4px_0_0_#000]';

export const imageRoot = definePrototype({
  rootSurface: {
    resolution: { kind: 'declared', tag: 'img' },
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
  name: 'brutalist-image-root',
  setup(def) {
    asImageRoot();
    const colorScheme = def.meta.preference('preference.colorScheme');
    def.rule({
      when: () => true,
      style: tw(IMAGE_SURFACE_TOKENS),
    });
    // Preserve high-contrast 2px frame and 4px offset shadow on dark canvases.
    def.rule({
      when: (read) => read.get(colorScheme) === 'dark',
      style: tw('border-foreground shadow-[4px_4px_0_0_var(--pui-foreground)]'),
    });
    // Base owns source/a11yMode/alternativeText/fit projection, loadingStatus
    // exposes and the loadingStatusChange event through the native image control.
    return () => null;
  },
});

export default imageRoot;
