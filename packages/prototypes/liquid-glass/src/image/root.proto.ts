// Neutral content projection: the Image View module keeps owning the native
// image target; ordinary framing travels through the existing style projection.
// Under Apple HIG Materials, Liquid Glass belongs exclusively to floating
// functional controls above content, never on the content image itself.
import { definePrototype, tw } from '@proto.ui/core/authoring';
import { asImageRoot } from '@proto.ui/prototypes-base/image/proto';

export type LiquidGlassImageRadius = 'none' | 'sm' | 'md' | 'lg' | 'xl' | '2xl' | 'full';

const RADIUS_KEYS = ['sm', 'md', 'lg', 'xl', '2xl', 'full'] as const;

const RADIUS_TOKENS: Record<(typeof RADIUS_KEYS)[number], string> = {
  sm: 'rounded-sm',
  md: 'rounded-md',
  lg: 'rounded-lg',
  xl: 'rounded-xl',
  '2xl': 'rounded-2xl',
  full: 'rounded-full',
};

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
  name: 'liquid-glass-image-root',
  setup(def) {
    const props = def.props.define({
      radius: {
        type: 'enum',
        empty: 'fallback',
        options: ['none', 'sm', 'md', 'lg', 'xl', '2xl', 'full'],
        default: 'none',
      },
    });

    // Base owns source/a11yMode/alternativeText/fit projection, loadingStatus
    // exposes and the loadingStatusChange event through the host-owned target.
    asImageRoot();
    // Neutral responsive framing on the adapter-selected image surface; fit,
    // source and loading remain with the existing host-owned Image View protocol.
    def.rule({
      when: () => true,
      style: tw('block max-w-full h-auto'),
    });

    for (let i = 0; i < RADIUS_KEYS.length; i++) {
      const radius = RADIUS_KEYS[i]!;
      def.rule({
        when: (read) => read.get(props.radius) === radius,
        style: tw(RADIUS_TOKENS[radius]),
      });
    }

    return () => null;
  },
});

export default imageRoot;
