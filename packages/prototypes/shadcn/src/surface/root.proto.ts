import { definePrototype, tw } from '@proto.ui/core/authoring';
import { asSurfaceRoot } from '@proto.ui/prototypes-base/surface/proto';
import {
  SHADCN_ACTION_RADIUS,
  SHADCN_MODERN_ACTION_STYLES,
  SHADCN_ACTION_FOCUS,
  SHADCN_SECONDARY_HOVER,
} from '../button/profiles';
import { SHADCN_STYLE_IDS } from '../style-scope/ids';

const SHADCN_LEGACY_ACTION_PROFILES = ['new-york-v4', 'new-york'] as const;

export const ShadcnSurfaceRoot = definePrototype({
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
  name: 'shadcn-surface-root',
  setup(def) {
    const inherited = asSurfaceRoot();
    const reducedMotion = def.meta.preference('preference.reducedMotion');
    const colorScheme = def.meta.preference('preference.colorScheme');
    const local = def.props.define({
      actionProfile: {
        type: 'enum',
        options: ['none', ...SHADCN_STYLE_IDS, 'new-york'],
        default: 'none',
      },
    });
    def.rule({
      when: (read) =>
        !(read.get(local.actionProfile) === 'none') &&
        read.get(inherited.fade) === false &&
        read.get(reducedMotion) === 'no-preference',
      style: tw('transition-[color,background-color,border-color,box-shadow,transform,opacity]'),
    });
    def.rule({
      when: (read) =>
        !(read.get(local.actionProfile) === 'none') &&
        read.get(inherited.fade) === false &&
        !(read.get(reducedMotion) === 'no-preference'),
      style: tw('transition-none'),
    });
    def.rule({
      when: (read) => read.get(inherited.variant) === 'scrim',
      style: tw('bg-black/80'),
    });
    def.rule({
      when: (read) => read.get(inherited.fade) === true,
      style: tw('surface-fade'),
    });
    def.rule({
      when: (read) =>
        read.get(inherited.fade) === true &&
        (read.get(inherited.transitionState) === 'closed' ||
          read.get(inherited.transitionState) === 'preparing' ||
          read.get(inherited.transitionState) === 'leaving'),
      style: tw('opacity-0'),
    });
    def.rule({
      when: (read) =>
        read.get(inherited.fade) === true &&
        (read.get(inherited.transitionState) === 'entering' ||
          read.get(inherited.transitionState) === 'entered'),
      style: tw('opacity-100'),
    });
    def.rule({
      when: (read) =>
        read.get(local.actionProfile) === 'none' && read.get(inherited.radius) === 'default',
      style: tw('rounded-xl'),
    });
    def.rule({
      when: (read) =>
        read.get(local.actionProfile) === 'none' && read.get(inherited.radius) === 'none',
      style: tw('rounded-none'),
    });
    def.rule({
      when: (read) =>
        read.get(local.actionProfile) === 'none' && read.get(inherited.radius) === 'sm',
      style: tw('rounded-sm'),
    });
    def.rule({
      when: (read) =>
        read.get(local.actionProfile) === 'none' && read.get(inherited.radius) === 'md',
      style: tw('rounded-md'),
    });
    def.rule({
      when: (read) =>
        read.get(local.actionProfile) === 'none' && read.get(inherited.radius) === 'lg',
      style: tw('rounded-lg'),
    });
    def.rule({
      when: (read) =>
        read.get(local.actionProfile) === 'none' && read.get(inherited.radius) === 'xl',
      style: tw('rounded-xl'),
    });
    def.rule({
      when: (read) =>
        read.get(local.actionProfile) === 'none' && read.get(inherited.radius) === 'full',
      style: tw('rounded-full'),
    });
    def.rule({
      when: (read) =>
        read.get(local.actionProfile) === 'none' && read.get(inherited.border) === 'all',
      style: tw('border border-border'),
    });
    def.rule({
      when: (read) =>
        read.get(local.actionProfile) === 'none' && read.get(inherited.border) === 'bottom',
      style: tw('border-b border-border'),
    });
    def.rule({
      when: (read) =>
        read.get(local.actionProfile) === 'none' && read.get(inherited.border) === 'none',
      style: tw('border-0'),
    });
    def.rule({
      when: (read) => read.get(inherited.variant) === 'transparent',
      style: tw('bg-transparent text-foreground'),
    });
    def.rule({
      when: (read) => read.get(inherited.variant) === 'outline',
      style: tw('bg-background text-foreground'),
    });
    def.rule({
      when: (read) => read.get(inherited.variant) === 'secondary',
      style: tw('bg-secondary text-secondary-foreground'),
    });
    def.rule({
      when: (read) => read.get(inherited.variant) === 'muted',
      style: tw('bg-muted text-foreground'),
    });
    def.rule({
      when: (read) => read.get(inherited.variant) === 'accent',
      style: tw('bg-accent text-accent-foreground'),
    });
    def.rule({
      when: (read) => read.get(inherited.variant) === 'solid',
      style: tw('bg-primary text-primary-foreground'),
    });
    def.rule({
      when: (read) => read.get(inherited.elevation) === 'raised',
      style: tw('shadow-sm'),
    });
    def.rule({
      when: (read) =>
        read.get(local.actionProfile) === 'none' && read.get(inherited.focusVisible) === true,
      style: tw(
        'forced-colors-focus-outline ring-2 ring-ring ring-offset-2 ring-offset-background'
      ),
    });
    def.rule({
      when: (read) =>
        read.get(local.actionProfile) === 'none' &&
        read.get(inherited.variant) === 'solid' &&
        read.get(inherited.hovered) === true,
      style: tw('bg-primary/80'),
    });
    def.rule({
      when: (read) =>
        read.get(local.actionProfile) === 'none' &&
        read.get(inherited.variant) === 'secondary' &&
        read.get(inherited.hovered) === true,
      style: tw('bg-secondary/80'),
    });
    def.rule({
      when: (read) =>
        read.get(local.actionProfile) === 'none' &&
        (read.get(inherited.variant) === 'outline' ||
          read.get(inherited.variant) === 'transparent') &&
        (read.get(inherited.hovered) === true || read.get(inherited.current) === true),
      style: tw('bg-muted text-foreground'),
    });
    def.rule({
      when: (read) =>
        read.get(local.actionProfile) === 'none' &&
        (read.get(inherited.variant) === 'outline' ||
          read.get(inherited.variant) === 'transparent') &&
        (read.get(inherited.hovered) === true || read.get(inherited.current) === true) &&
        read.get(colorScheme) === 'dark',
      style: tw('bg-muted/50'),
    });
    // Explicit source-bound appearance only. No interaction owner is created.
    for (let i = 0; i < SHADCN_MODERN_ACTION_STYLES.length; i++) {
      const profile = SHADCN_MODERN_ACTION_STYLES[i]!;
      def.rule({
        when: (read) =>
          read.get(local.actionProfile) === profile &&
          read.get(inherited.pressed) === true &&
          !(read.get(reducedMotion) === 'reduce'),
        style: tw('translate-y-px'),
      });
      def.rule({
        when: (read) => read.get(local.actionProfile) === profile,
        style: tw(
          'border border-transparent bg-clip-padding outline-none',
          SHADCN_ACTION_RADIUS[profile]
        ),
      });
      def.rule({
        when: (read) =>
          read.get(local.actionProfile) === profile &&
          read.get(inherited.variant) === 'outline' &&
          read.get(inherited.border) === 'all' &&
          read.get(inherited.focusVisible) === false,
        style: tw('border-border'),
      });
      def.rule({
        when: (read) =>
          read.get(local.actionProfile) === profile &&
          read.get(inherited.border) === 'bottom' &&
          read.get(inherited.focusVisible) === false,
        style: tw('border-b border-border'),
      });
      def.rule({
        when: (read) =>
          read.get(local.actionProfile) === profile && read.get(inherited.focusVisible) === true,
        style: tw('forced-colors-focus-outline', SHADCN_ACTION_FOCUS[profile]),
      });
      def.rule({
        when: (read) =>
          read.get(local.actionProfile) === profile &&
          read.get(inherited.variant) === 'solid' &&
          read.get(inherited.hovered) === true,
        style: tw('bg-primary/80'),
      });
      def.rule({
        when: (read) =>
          read.get(local.actionProfile) === profile &&
          read.get(inherited.variant) === 'secondary' &&
          read.get(inherited.hovered) === true,
        style: tw(SHADCN_SECONDARY_HOVER),
      });
      def.rule({
        when: (read) =>
          read.get(local.actionProfile) === profile &&
          (read.get(inherited.variant) === 'transparent' ||
            read.get(inherited.variant) === 'outline') &&
          read.get(inherited.hovered) === true,
        style: tw('bg-muted text-foreground'),
      });
      def.rule({
        when: (read) =>
          read.get(local.actionProfile) === profile &&
          (read.get(inherited.variant) === 'transparent' ||
            read.get(inherited.variant) === 'outline') &&
          read.get(inherited.hovered) === true &&
          read.get(colorScheme) === 'dark',
        style: tw('bg-muted/50'),
      });
    }
    // Legacy appearance has its own paint and never inherits modern motion.
    for (let i = 0; i < SHADCN_LEGACY_ACTION_PROFILES.length; i++) {
      const profile = SHADCN_LEGACY_ACTION_PROFILES[i]!;
      def.rule({
        when: (read) => read.get(local.actionProfile) === profile,
        style: tw('rounded-md outline-none'),
      });
      def.rule({
        when: (read) =>
          read.get(local.actionProfile) === profile &&
          read.get(inherited.variant) === 'outline' &&
          read.get(inherited.border) === 'all' &&
          read.get(inherited.focusVisible) === false,
        style: tw('border border-border'),
      });
      def.rule({
        when: (read) =>
          read.get(local.actionProfile) === profile &&
          read.get(inherited.border) === 'bottom' &&
          read.get(inherited.focusVisible) === false,
        style: tw('border-b border-border'),
      });
      def.rule({
        when: (read) =>
          read.get(local.actionProfile) === profile && read.get(inherited.focusVisible) === true,
        style: tw('forced-colors-focus-outline', SHADCN_ACTION_FOCUS[profile]),
      });
      def.rule({
        when: (read) =>
          read.get(local.actionProfile) === profile &&
          read.get(inherited.variant) === 'solid' &&
          read.get(inherited.hovered) === true,
        style: tw('bg-primary/90'),
      });
      def.rule({
        when: (read) =>
          read.get(local.actionProfile) === profile &&
          read.get(inherited.variant) === 'secondary' &&
          read.get(inherited.hovered) === true,
        style: tw('bg-secondary/80'),
      });
      def.rule({
        when: (read) =>
          read.get(local.actionProfile) === profile &&
          (read.get(inherited.variant) === 'transparent' ||
            read.get(inherited.variant) === 'outline') &&
          read.get(inherited.hovered) === true,
        style: tw('bg-accent text-accent-foreground'),
      });
      def.rule({
        when: (read) =>
          read.get(local.actionProfile) === profile &&
          (read.get(inherited.variant) === 'transparent' ||
            read.get(inherited.variant) === 'outline') &&
          read.get(inherited.hovered) === true &&
          read.get(colorScheme) === 'dark',
        style: tw('bg-accent/50'),
      });
    }
    return (renderer) => renderer.slot();
  },
});
export default ShadcnSurfaceRoot;
