import { definePrototype, tw } from '@proto.ui/core/authoring';
import { asToggle } from '@proto.ui/prototypes-base/toggle/proto';
import { SHADCN_STYLE_IDS } from '../style-scope/ids';
import { setupShadcnStyleSelection04 } from '../style-scope/authoring';
import {
  TOGGLE_COMMON,
  TOGGLE_PROFILE,
  TOGGLE_OUTLINE,
  TOGGLE_FOCUS,
  TOGGLE_SIZE,
} from './profiles';

const TOGGLE_VARIANTS = ['default', 'outline'] as const;
const TOGGLE_SIZES = ['default', 'sm', 'lg'] as const;

const toggle = definePrototype({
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
  name: 'shadcn-toggle',
  setup(def) {
    // No second selection, activation, focus or disabled owner.
    const { active, disabled, hovered, focusVisible } = asToggle();

    const props = def.props.define({
      variant: { type: 'enum', options: TOGGLE_VARIANTS, default: 'default' },
      size: { type: 'enum', options: TOGGLE_SIZES, default: 'default' },
    });

    const style = setupShadcnStyleSelection04(def, 'new-york-v4');
    const reducedMotion = def.meta.preference('preference.reducedMotion');

    def.rule({
      when: () => true,
      style: tw(TOGGLE_COMMON),
    });
    def.rule({
      when: (read) => read.get(props.variant) === 'default',
      style: tw('bg-transparent'),
    });
    for (let i = 0; i < SHADCN_STYLE_IDS.length; i++) {
      const profile = SHADCN_STYLE_IDS[i]!;
      def.rule({
        when: (read) => read.get(style) === profile,
        style: tw(TOGGLE_PROFILE[profile]),
      });
      def.rule({
        when: (read) => read.get(style) === profile && read.get(props.variant) === 'outline',
        style: tw(TOGGLE_OUTLINE[profile]),
      });
      for (let j = 0; j < TOGGLE_SIZES.length; j++) {
        const size = TOGGLE_SIZES[j]!;
        def.rule({
          when: (read) => read.get(style) === profile && read.get(props.size) === size,
          style: tw(TOGGLE_SIZE[`${profile}-${size}`]),
        });
      }
    }
    // Modern CSS uses muted for pressed/selected and foreground only on hover;
    // independently retained New York uses accent/accent-foreground for active.
    def.rule({
      when: (read) => read.get(style) !== 'new-york-v4' && read.get(active),
      style: tw('bg-muted'),
    });
    def.rule({
      when: (read) => read.get(style) !== 'new-york-v4' && read.get(hovered),
      style: tw('bg-muted text-foreground'),
    });
    def.rule({
      when: (read) => read.get(style) === 'new-york-v4' && read.get(active),
      style: tw('bg-accent text-accent-foreground'),
    });
    def.rule({
      when: (read) =>
        read.get(style) === 'new-york-v4' &&
        read.get(props.variant) === 'default' &&
        read.get(hovered) &&
        !read.get(active),
      style: tw('bg-muted text-muted-foreground'),
    });
    def.rule({
      when: (read) =>
        read.get(style) === 'new-york-v4' &&
        read.get(props.variant) === 'outline' &&
        read.get(hovered) &&
        !read.get(active),
      style: tw('bg-accent text-accent-foreground'),
    });
    // Focus follows outline border paint so border-ring remains authoritative.
    for (let i = 0; i < SHADCN_STYLE_IDS.length; i++) {
      const profile = SHADCN_STYLE_IDS[i]!;
      def.rule({
        when: (read) => read.get(style) === profile && read.get(focusVisible),
        style: tw(TOGGLE_FOCUS[profile]),
      });
    }
    def.rule({
      when: (read) => read.get(focusVisible),
      style: tw('forced-colors-focus-outline'),
    });
    def.rule({
      when: (read) => read.get(reducedMotion) === 'reduce',
      style: tw('transition-none'),
    });
    def.rule({
      when: (read) => read.get(disabled),
      style: tw('pointer-events-none opacity-50'),
    });

    return (r) => r.slot();
  },
});

/** P-SHADCN-TOGGLE-COMPATIBILITY-SUBSET remains draft: upstream pressed aliases,
 * native forwarding, invalid/glyph selectors and native visual closure remain
 * independent gaps. Style updates never replace the inherited active owner.
 */
export default toggle;
