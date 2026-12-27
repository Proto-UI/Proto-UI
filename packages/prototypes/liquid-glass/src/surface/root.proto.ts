// Ordinary content by default; an eligible functional shell may explicitly opt into material.
import { definePrototype, tw } from '@proto.ui/core/authoring';
import {
  asSurfaceRoot,
  type SurfaceRootProps as BaseSurfaceRootProps,
  type SurfaceRootExposes,
} from '@proto.ui/prototypes-base/surface';
import { COMMAND_HOVER, COMMAND_PRESS } from '../interactive-surface';
export type SurfaceRootProps = BaseSurfaceRootProps & {
  /** Explicitly request the existing material capability; ordinary paint is the default. */
  material?: 'auto' | 'opaque';
};
export const LiquidGlassSurfaceRoot = definePrototype({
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
  name: 'liquid-glass-surface-root',
  setup(def) {
    const inherited = asSurfaceRoot();
    const reducedMotion = def.meta.preference('preference.reducedMotion');
    const local = def.props.define({
      material: { type: 'enum', options: ['auto', 'opaque'], default: 'opaque' },
    });
    def.view.material({ source: { kind: 'in-app-backdrop' } });
    def.rule({
      when: (read) =>
        (read.get(inherited.elevation) === 'raised' || read.get(local.material) === 'auto') &&
        read.get(inherited.fade) === false &&
        read.get(reducedMotion) === 'no-preference',
      style: tw('transition-shadow'),
    });
    def.rule({
      when: (read) =>
        (read.get(inherited.elevation) === 'raised' || read.get(local.material) === 'auto') &&
        read.get(inherited.fade) === false &&
        !(read.get(reducedMotion) === 'no-preference'),
      style: tw('transition-none'),
    });
    def.rule({
      when: (read) =>
        read.get(local.material) === 'auto' &&
        (read.get(inherited.variant) === 'outline' ||
          read.get(inherited.variant) === 'secondary' ||
          read.get(inherited.variant) === 'muted'),
      material: { intent: 'liquid-glass', variant: 'regular' },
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
      when: (read) => read.get(inherited.radius) === 'default',
      style: tw('rounded-xl'),
    });
    def.rule({
      when: (read) => read.get(inherited.radius) === 'none',
      style: tw('rounded-none'),
    });
    def.rule({
      when: (read) => read.get(inherited.radius) === 'sm',
      style: tw('rounded-sm'),
    });
    def.rule({
      when: (read) => read.get(inherited.radius) === 'md',
      style: tw('rounded-md'),
    });
    def.rule({
      when: (read) => read.get(inherited.radius) === 'lg',
      style: tw('rounded-lg'),
    });
    def.rule({
      when: (read) => read.get(inherited.radius) === 'xl',
      style: tw('rounded-xl'),
    });
    def.rule({
      when: (read) => read.get(inherited.radius) === 'full',
      style: tw('rounded-full'),
    });
    def.rule({
      when: (read) => read.get(inherited.border) === 'all',
      style: tw('border border-border'),
    });
    def.rule({
      when: (read) => read.get(inherited.border) === 'bottom',
      style: tw('border-b border-border'),
    });
    def.rule({
      when: (read) => read.get(inherited.border) === 'none',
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
        read.get(local.material) === 'auto' &&
        (read.get(inherited.variant) === 'outline' ||
          read.get(inherited.variant) === 'secondary' ||
          read.get(inherited.variant) === 'muted') &&
        (read.get(inherited.hovered) === true || read.get(inherited.current) === true) &&
        read.get(inherited.focusVisible) === false,
      style: tw(COMMAND_HOVER),
    });
    def.rule({
      when: (read) =>
        read.get(local.material) === 'auto' &&
        (read.get(inherited.variant) === 'outline' ||
          read.get(inherited.variant) === 'secondary' ||
          read.get(inherited.variant) === 'muted') &&
        (read.get(inherited.hovered) === true || read.get(inherited.current) === true) &&
        read.get(inherited.focusVisible) === true,
      style: tw('shadow-md'),
    });
    def.rule({
      when: (read) => read.get(inherited.focusVisible) === true,
      style: tw(
        'forced-colors-focus-outline ring-2 ring-ring ring-offset-2 ring-offset-background'
      ),
    });
    def.rule({
      when: (read) =>
        read.get(inherited.variant) === 'solid' && read.get(inherited.hovered) === true,
      style: tw('bg-primary/80'),
    });
    def.rule({
      when: (read) =>
        read.get(local.material) === 'opaque' &&
        (read.get(inherited.variant) === 'outline' ||
          read.get(inherited.variant) === 'secondary' ||
          read.get(inherited.variant) === 'transparent') &&
        (read.get(inherited.hovered) === true || read.get(inherited.current) === true),
      style: tw('bg-muted text-foreground'),
    });
    def.rule({
      when: (read) => read.get(local.material) === 'auto' && read.get(inherited.pressed) === true,
      style: tw(COMMAND_PRESS),
    });
    def.rule({
      when: (read) =>
        read.get(local.material) === 'opaque' &&
        read.get(inherited.pressed) === true &&
        read.get(reducedMotion) === 'no-preference',
      style: tw('translate-y-px', COMMAND_PRESS),
    });
    def.rule({
      when: (read) =>
        read.get(local.material) === 'opaque' &&
        read.get(inherited.pressed) === true &&
        !(read.get(reducedMotion) === 'no-preference'),
      style: tw(COMMAND_PRESS),
    });
    return (renderer) => renderer.slot();
  },
});
export default LiquidGlassSurfaceRoot;
