import { definePrototype, tw } from '@proto.ui/core/authoring';
import { setupHoverCardContent } from '@proto.ui/prototypes-base/hover-card/content/proto';
import type { HoverCardContentProps } from '@proto.ui/prototypes-base/hover-card';

export interface LiquidGlassHoverCardContentProps extends HoverCardContentProps {
  /** Surface prominence hierarchy: regular floating glass or tinted prominent card. */
  variant?: 'regular' | 'prominent';
  /** Auto enables liquid-glass material when live host support is affirmative; opaque opts out. */
  material?: 'auto' | 'opaque';
}

const FILLS = {
  regular: 'bg-secondary text-secondary-foreground',
  prominent: 'bg-primary text-primary-foreground',
} as const;

const SIDES = ['bottom', 'top', 'left', 'right'] as const;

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
  name: 'liquid-glass-hover-card-content',
  setup(def) {
    const behavior = setupHoverCardContent(def, { enterDuration: 150, leaveDuration: 150 });
    const { open, side, transitionState } = behavior;
    const props = def.props.define({
      variant: {
        type: 'enum',
        options: ['regular', 'prominent'],
        default: 'regular',
        empty: 'fallback',
      },
      material: {
        type: 'enum',
        options: ['auto', 'opaque'],
        default: 'auto',
        empty: 'fallback',
      },
    });
    const reducedTransparency = def.meta.preference('preference.reducedTransparency');
    const forcedColors = def.meta.preference('preference.forcedColors');
    const colorScheme = def.meta.preference('preference.colorScheme');
    const reducedMotion = def.meta.preference('preference.reducedMotion');

    // Concentric outer surface (rounded-2xl + p-4 pairs with rounded-xl inner items)
    // with complete opaque fallback when translucency is reduced or unavailable.
    def.rule({
      when: () => true,
      style: tw(
        'rounded-2xl border border-border shadow-md p-4 z-50 w-80 max-w-[var(--proto-ui-available-width)] max-h-[var(--proto-ui-available-height)] overflow-y-auto grid gap-3 text-sm text-start outline-none transition-none duration-150'
      ),
    });
    def.rule({
      when: (read) => read.get(props.variant) === 'regular',
      style: tw(FILLS.regular),
    });
    def.rule({
      when: (read) => read.get(props.variant) === 'prominent',
      style: tw(FILLS.prominent),
    });

    // Specular inner rim highlight and elevated floating depth when transparency is permitted.
    def.rule({
      when: (read) =>
        read.get(props.material) === 'auto' &&
        read.get(reducedTransparency) === 'no-preference' &&
        read.get(forcedColors) === 'none',
      style: tw('ring-1 ring-inset ring-foreground/10 shadow-lg'),
    });
    def.rule({
      when: (read) =>
        read.get(props.material) === 'auto' &&
        read.get(colorScheme) === 'dark' &&
        read.get(reducedTransparency) === 'no-preference' &&
        read.get(forcedColors) === 'none',
      style: tw('shadow-xl'),
    });

    // Keep entry/leave keyframes inside Base's finite transition phases so no
    // forwards-filled transform blocks optical compositing at rest.
    def.rule({
      when: (read) =>
        read.get(open) &&
        read.get(transitionState) === 'entering' &&
        read.get(reducedMotion) === 'no-preference',
      style: tw('animate-in fade-in-0 zoom-in-95'),
    });
    def.rule({
      when: (read) =>
        !read.get(open) &&
        read.get(transitionState) === 'leaving' &&
        read.get(reducedMotion) === 'no-preference',
      style: tw('animate-out fade-out-0 zoom-out-95'),
    });
    for (let i = 0; i < SIDES.length; i++) {
      const from = SIDES[i]!;
      const slide =
        from === 'bottom'
          ? 'slide-in-from-top-2'
          : from === 'top'
            ? 'slide-in-from-bottom-2'
            : from === 'left'
              ? 'slide-in-from-right-2'
              : 'slide-in-from-left-2';
      def.rule({
        when: (read) =>
          read.get(open) &&
          read.get(transitionState) === 'entering' &&
          read.get(reducedMotion) === 'no-preference' &&
          read.get(side) === from,
        style: tw(slide),
      });
    }

    def.view.material({ source: { kind: 'in-app-backdrop' } });
    def.rule({
      when: (read) =>
        read.get(open) &&
        read.get(props.material) === 'auto' &&
        read.get(props.variant) === 'regular',
      material: { intent: 'liquid-glass' },
    });
    def.rule({
      when: (read) =>
        read.get(open) &&
        read.get(props.material) === 'auto' &&
        read.get(props.variant) === 'prominent',
      material: { intent: 'liquid-glass', variant: 'regular', tint: 'style-fill' },
    });
    return (r) => r.slot();
  },
});

export default hoverCardContent;
