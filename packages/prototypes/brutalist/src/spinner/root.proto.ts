import { asAccessible, definePrototype, tw } from '@proto.ui/core/authoring';

export type BrutalistSpinnerSize = 'sm' | 'md' | 'lg';

const SPINNER_SIZES = ['sm', 'md', 'lg'] as const;

// D-BRUTALIST-STYLED-ONLY-ADMISSION-0001-SPINNER-API
const SPINNER_SIZE_TOKENS: Record<BrutalistSpinnerSize, string> = {
  sm: 'h-4 w-4',
  md: 'h-6 w-6',
  lg: 'h-8 w-8',
};

// D-BRUTALIST-STYLED-ONLY-ADMISSION-0001-SPINNER-VISUAL
// A circular ring avoids diagonal corner overshoot while rotating.
// Keep the open arc and other sides in one v0 border-color intent.
const SPINNER_VISUAL_TOKENS =
  'inline-block shrink-0 rounded-full border-2 border-[transparent_currentColor_currentColor_currentColor] bg-transparent animate-spin will-change-transform';

export const BrutalistSpinnerRoot = definePrototype({
  rootSurface: {
    resolution: { kind: 'host' },
    layout: {
      kind: 'explicit',
      targets: {
        react: 'inline-block',
        vue3: 'inline-block',
        vue2: 'inline-block',
        'web-components': 'inline-block',
        gpui: 'box',
        flutter: 'box',
      },
    },
  },
  name: 'brutalist-spinner-root',
  setup(def) {
    // P-BRUTALIST-SPINNER-DIRECT-OWNERSHIP: always aria-hidden, roleless,
    // non-focusable, and contentless; loading/busy/announcement stay parent-owned.
    const accessible = asAccessible();
    accessible.tree({ hidden: true });
    // D-BRUTALIST-STYLED-ONLY-ADMISSION-0001-SPINNER-API
    const props = def.props.define({
      size: {
        type: 'enum',
        empty: 'fallback',
        options: SPINNER_SIZES,
        default: 'md',
      },
    });
    // D-BRUTALIST-STYLED-ONLY-ADMISSION-0001-SPINNER-BOUNDARY
    // Spinner is always aria-hidden, roleless, non-focusable, and contentless;
    // loading/busy/announcement semantics stay parent-owned.
    // D-BRUTALIST-STYLED-ONLY-ADMISSION-0001-SPINNER-VISUAL
    def.rule({
      when: () => true,
      style: tw(SPINNER_VISUAL_TOKENS),
    });
    // P-BRUTALIST-SPINNER-MOTION-REDUCED-MOTION: the reduced-motion fallback
    // is a generated @media (prefers-reduced-motion: reduce) rule emitted by
    // the CLI renderer whenever animate-spin projects; the open edge stays.
    // D-BRUTALIST-STYLED-ONLY-ADMISSION-0001-SPINNER-API
    for (let i = 0; i < SPINNER_SIZES.length; i++) {
      const size = SPINNER_SIZES[i]!;
      def.rule({
        when: (read) => read.get(props.size) === size,
        style: tw(SPINNER_SIZE_TOKENS[size]),
      });
    }
    return () => null;
  },
});

export default BrutalistSpinnerRoot;
