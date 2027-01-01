import { definePrototype, tw } from '@proto.ui/core/authoring';
import { setupHoverCardContent } from '@proto.ui/prototypes-base/hover-card/content/proto';
import type { HoverCardContentProps } from '@proto.ui/prototypes-base/hover-card';
import { EDGE, FILL_PROMINENT, POPOVER } from '../overlay-surface';

export interface LiquidGlassHoverCardContentProps extends HoverCardContentProps {
  /** Surface prominence hierarchy: regular floating glass or tinted prominent card. */
  variant?: 'regular' | 'prominent';
  /** Auto enables liquid-glass material when live host support is affirmative; opaque opts out. */
  material?: 'auto' | 'opaque';
}

const SIDES = ['bottom', 'top', 'left', 'right'] as const;

const hoverCardContent = definePrototype({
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
    const contrast = def.meta.preference('preference.contrast');
    const forcedColors = def.meta.preference('preference.forcedColors');
    const reducedMotion = def.meta.preference('preference.reducedMotion');
    const profile = def.meta.preference('preference.controlProfile');

    // Apple's popover without an arrow. Its corners are tighter on macOS.
    def.rule({
      when: () => true,
      style: tw(
        POPOVER,
        'font-sans p-4 z-50 max-w-[var(--proto-ui-available-width)] max-h-[var(--proto-ui-available-height)] overflow-y-auto grid gap-3 text-sm text-start outline-none transition-none duration-150'
      ),
    });
    def.rule({
      when: (read) => read.get(profile) === 'fine',
      style: tw('rounded-continuous-[20px]'),
    });
    def.rule({
      when: (read) => read.get(props.variant) === 'prominent',
      style: tw(FILL_PROMINENT),
    });
    // The glass draws its own edge. Without it the shape needs a line.
    def.rule({
      when: (read) => read.get(contrast) === 'more' || read.get(forcedColors) === 'active',
      style: tw(EDGE),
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
    const glassy = def.derive<boolean>(
      'glassy',
      (read) =>
        read.get(open) &&
        read.get(props.material) === 'auto' &&
        read.get(reducedTransparency) !== 'reduce' &&
        read.get(forcedColors) !== 'active'
    );
    def.rule({
      when: (read) =>
        read.get(glassy) && read.get(props.variant) === 'regular' && read.get(profile) !== 'fine',
      material: { intent: 'liquid-glass' },
    });
    // Panels of macOS are frosted: more blur, no bend and an even line at the edge.
    def.rule({
      when: (read) =>
        read.get(glassy) && read.get(props.variant) === 'regular' && read.get(profile) === 'fine',
      material: { intent: 'liquid-glass', variant: 'frosted' },
    });
    def.rule({
      when: (read) => read.get(glassy) && read.get(props.variant) === 'prominent',
      material: { intent: 'liquid-glass', variant: 'regular', tint: 'style-fill' },
    });
    return (r) => r.el('div', {}, [r.slot()]);
  },
});

export default hoverCardContent;
