import { definePrototype, tw } from '@proto.ui/core/authoring';
import { setupHoverCardContent } from '@proto.ui/prototypes-base/hover-card/content/proto';
import { setupShadcnStyleSelection04 } from '../style-scope/authoring';
import { SHADCN_STYLE_IDS } from '../style-scope/ids';
import { HOVER_CARD_PANEL } from './recipes';
import { POPUP_CLOSE_TOKENS, POPUP_OPEN_TOKENS, POPUP_SIDE_TOKENS } from '../popover/popup-paint';

const SIDES = ['top', 'bottom', 'left', 'right'] as const;

const hoverCardContent = definePrototype({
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
  name: 'shadcn-hover-card-content',
  setup(def) {
    // P-SHADCN-HOVER-CARD-CONTENT-BASE-INHERITANCE,
    // P-SHADCN-HOVER-CARD-CONTENT-CURRENT-BASE-DEVIATIONS
    const hoverCard = setupHoverCardContent(def, { enterDuration: 200, leaveDuration: 200 });
    const { open, side } = hoverCard;
    const style = setupShadcnStyleSelection04(def, 'new-york-v4');
    const colorScheme = def.meta.preference('preference.colorScheme');

    // P-SHADCN-HOVER-CARD-CONTENT-CURRENT-VISUAL-SURFACE
    // All profiles use keyframes, not transitions of positioning or panel paint.
    def.rule({ when: () => true, style: tw('z-50 outline-none transition-none text-start') });

    for (let i = 0; i < SHADCN_STYLE_IDS.length; i++) {
      const profile = SHADCN_STYLE_IDS[i]!;
      def.rule({
        when: (read) => read.get(style) === profile,
        style: tw(HOVER_CARD_PANEL[profile]),
      });
    }
    // Luma and Rhea explicitly strengthen their five-percent surface ring in dark mode.
    const darkRingProfiles = ['luma', 'rhea'] as const;
    for (let i = 0; i < darkRingProfiles.length; i++) {
      const profile = darkRingProfiles[i]!;
      def.rule({
        when: (read) => read.get(style) === profile && read.get(colorScheme) !== 'dark',
        style: tw('ring-foreground/5'),
      });
      def.rule({
        when: (read) => read.get(style) === profile && read.get(colorScheme) === 'dark',
        style: tw('ring-foreground/10'),
      });
    }

    // P-SHADCN-HOVER-CARD-CONTENT-OPEN-AND-SIDE-STYLES
    def.rule({
      when: (read) => read.get(open),
      style: tw(POPUP_OPEN_TOKENS),
    });
    def.rule({
      when: (read) => !read.get(open),
      style: tw(POPUP_CLOSE_TOKENS),
    });
    for (let i = 0; i < SIDES.length; i++) {
      const from = SIDES[i]!;
      def.rule({
        when: (read) => read.get(open) && read.get(side) === from,
        style: tw(POPUP_SIDE_TOKENS[from]),
      });
    }
    return (r) => r.slot();
  },
});

/** P-SHADCN-HOVER-CARD-CONTENT-DIRECT-ENTRY; parity is bounded by P-SHADCN-HOVER-CARD-CONTENT-COMPATIBILITY-SUBSET. */

export default hoverCardContent;
