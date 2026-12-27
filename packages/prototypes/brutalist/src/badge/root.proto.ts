import { definePrototype, tw } from '@proto.ui/core/authoring';

export type BrutalistBadgeTone = 'accent' | 'info' | 'danger';

const BADGE_TONES = ['accent', 'info', 'danger'] as const;

// P-BRUTALIST-BADGE-TONES
const BADGE_TONE_TOKENS: Record<BrutalistBadgeTone, string> = {
  accent: 'bg-canary text-canary-foreground',
  info: 'bg-sky text-sky-foreground',
  danger: 'bg-coral text-coral-foreground',
};

// P-BRUTALIST-BADGE-PASSIVE-BOUNDARY: consumers own status semantics; composed controls own interaction.
export const BrutalistBadgeRoot = definePrototype({
  rootSurface: {
    resolution: { kind: 'host' },
    layout: {
      kind: 'explicit',
      targets: {
        react: 'inline-flex',
        vue3: 'inline-flex',
        vue2: 'inline-flex',
        'web-components': 'inline-flex',
        gpui: 'row',
        flutter: 'row',
      },
    },
  },
  name: 'brutalist-badge-root',
  setup(def) {
    // P-BRUTALIST-BADGE-TONES
    const props = def.props.define({
      tone: {
        type: 'enum',
        options: BADGE_TONES,
        default: 'accent',
        empty: 'fallback',
      },
    });
    // P-BRUTALIST-BADGE-VISUAL-GRAMMAR
    // Retain the passive S1 recipe: this Badge has no admitted Root clipping owner.
    def.rule({
      when: () => true,
      style: tw(
        'inline-flex w-fit shrink-0 items-center justify-center gap-1 whitespace-nowrap rounded-base border-2 border-black px-2.5 py-0.5 font-sans font-medium text-xs'
      ),
    });
    // P-BRUTALIST-BADGE-TONES
    for (let i = 0; i < BADGE_TONES.length; i++) {
      const tone = BADGE_TONES[i]!;
      def.rule({
        when: (read) => read.get(props.tone) === tone,
        style: tw(BADGE_TONE_TOKENS[tone]),
      });
    }
    return (renderer) => renderer.slot();
  },
});

export default BrutalistBadgeRoot;
