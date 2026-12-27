import { definePrototype, tw } from '@proto.ui/core/authoring';
import { asSurfaceRoot } from '@proto.ui/prototypes-base/surface/proto';
import {
  BRUTALIST_ACTION_MOTION_TOKENS,
  BRUTALIST_HOVER_LIFT_TOKENS,
  BRUTALIST_PRESS_TOKENS,
} from '../style';
export const BrutalistSurfaceRoot = definePrototype({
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
  name: 'brutalist-surface-root',
  setup(def) {
    const inherited = asSurfaceRoot();
    const reducedMotion = def.meta.preference('preference.reducedMotion');
    // Raised action surfaces share Button timing, not its semantic owner.
    // Fade keeps its separately governed opacity clock and duration input.
    def.rule({
      when: (read) =>
        read.get(inherited.elevation) === 'raised' &&
        read.get(inherited.fade) === false &&
        read.get(reducedMotion) === 'no-preference',
      style: tw(BRUTALIST_ACTION_MOTION_TOKENS),
    });
    def.rule({
      when: (read) =>
        read.get(inherited.elevation) === 'raised' &&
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
      when: (read) => read.get(inherited.radius) === 'default',
      style: tw('rounded-base'),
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
      style: tw('border-2 border-border'),
    });
    def.rule({
      when: (read) => read.get(inherited.border) === 'bottom',
      style: tw('border-b-2 border-border'),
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
      style: tw('bg-secondary-background text-foreground'),
    });
    def.rule({
      when: (read) => read.get(inherited.variant) === 'muted',
      style: tw('bg-muted text-foreground'),
    });
    def.rule({
      when: (read) => read.get(inherited.variant) === 'accent',
      style: tw('bg-canary text-canary-foreground'),
    });
    def.rule({
      when: (read) => read.get(inherited.variant) === 'solid',
      style: tw('bg-main text-main-foreground'),
    });
    def.rule({
      when: (read) => read.get(inherited.elevation) === 'raised',
      style: tw('shadow-[4px_4px_0_0_#000]'),
    });
    def.rule({
      when: (read) => read.get(inherited.focusVisible) === true,
      style: tw(
        'forced-colors-focus-outline ring-2 ring-ring ring-offset-2 ring-offset-background'
      ),
    });
    def.rule({
      when: (read) =>
        read.get(inherited.elevation) === 'raised' && read.get(inherited.hovered) === true,
      style: tw(BRUTALIST_HOVER_LIFT_TOKENS),
    });
    def.rule({
      when: (read) =>
        read.get(inherited.elevation) === 'raised' && read.get(inherited.pressed) === true,
      style: tw(BRUTALIST_PRESS_TOKENS),
    });
    def.rule({
      when: (read) =>
        (read.get(inherited.variant) === 'outline' ||
          read.get(inherited.variant) === 'transparent') &&
        (read.get(inherited.hovered) === true || read.get(inherited.current) === true),
      style: tw('bg-muted text-foreground'),
    });
    return (renderer) => renderer.slot();
  },
});
export default BrutalistSurfaceRoot;
