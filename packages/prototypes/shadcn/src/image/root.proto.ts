import { definePrototype, tw } from '@proto.ui/core/authoring';
import { asImageRoot } from '@proto.ui/prototypes-base/image/proto';
import { setupShadcnStyleSelection04 } from '../style-scope/authoring';

export type ShadcnImageRadius = 'default' | 'none' | 'sm' | 'md' | 'lg' | 'xl' | 'full';

const EXPLICIT_RADIUS_KEYS = ['none', 'sm', 'md', 'lg', 'xl', 'full'] as const;

const EXPLICIT_RADIUS: Record<(typeof EXPLICIT_RADIUS_KEYS)[number], string> = {
  none: 'rounded-none',
  sm: 'rounded-sm',
  md: 'rounded-md',
  lg: 'rounded-lg',
  xl: 'rounded-xl',
  full: 'rounded-full',
};

/** Proto extension: neutral Image View with Shadcn framing and style-profile radii. */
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
  name: 'shadcn-image-root',
  setup(def) {
    const props = def.props.define({
      radius: {
        type: 'enum',
        empty: 'fallback',
        options: ['default', 'none', 'sm', 'md', 'lg', 'xl', 'full'],
        default: 'default',
      },
    });

    asImageRoot();
    const style = setupShadcnStyleSelection04(def, 'new-york-v4');

    // Neutral responsive framing on the host-owned image target.
    def.rule({
      when: () => true,
      style: tw('block max-w-full h-auto'),
    });

    // Profile-driven default corner radii when `radius` is `'default'`.
    def.rule({
      when: (read) => {
        const s = read.get(style);
        return read.get(props.radius) === 'default' && (s === 'lyra' || s === 'sera');
      },
      style: tw('rounded-none'),
    });
    def.rule({
      when: (read) => {
        const s = read.get(style);
        return (
          read.get(props.radius) === 'default' &&
          (s === 'vega' || s === 'mira' || s === 'new-york-v4')
        );
      },
      style: tw('rounded-md'),
    });
    def.rule({
      when: (read) => read.get(props.radius) === 'default' && read.get(style) === 'nova',
      style: tw('rounded-lg'),
    });
    def.rule({
      when: (read) => {
        const s = read.get(style);
        return (
          read.get(props.radius) === 'default' && (s === 'maia' || s === 'luma' || s === 'rhea')
        );
      },
      style: tw('rounded-xl'),
    });

    // Explicit caller radius overrides.
    for (let i = 0; i < EXPLICIT_RADIUS_KEYS.length; i++) {
      const radius = EXPLICIT_RADIUS_KEYS[i]!;
      def.rule({
        when: (read) => read.get(props.radius) === radius,
        style: tw(EXPLICIT_RADIUS[radius]),
      });
    }

    // Preserve the module-owned target through the native image control.
    return () => null;
  },
});

export default imageRoot;
