import {
  COMMAND_BLOCKED,
  COMMAND_FOCUS,
  COMMAND_HOVER,
  COMMAND_PRESS,
} from '../interactive-surface';
import { definePrototype, tw } from '@proto.ui/core/authoring';
import { asSwitchRoot } from '@proto.ui/prototypes-base/switch/root/proto';

const MATERIAL_MODES = ['auto', 'opaque'] as const;

// Proto design-language Switch, not an Apple-native switch implementation.
// Base remains the sole owner of checked, drag preview, activation,
// cancellation, focus and disabled; this setup adds family paint and optical intent only.
const switchRoot = definePrototype({
  name: 'liquid-glass-switch-root',
  setup(def) {
    const { checked, disabled, hovered, pressed, focusVisible } = asSwitchRoot();
    const props = def.props.define({
      material: {
        type: 'enum',
        options: MATERIAL_MODES,
        default: 'auto',
        empty: 'fallback',
      },
    });
    const reducedMotion = def.meta.preference('preference.reducedMotion');

    // Project-owned 3rem × 1.75rem capsule with a sliding thumb, guided by HIG's
    // on/off silhouette rather than an Apple pixel-size or native implementation.
    // The Thumb paints the moving circle; this track owns its state colors.
    def.rule({
      when: () => true,
      style: tw(
        'relative inline-flex h-7 w-12 shrink-0 items-center rounded-full border border-border bg-muted text-foreground px-0.5 outline-none select-none cursor-pointer transition-shadow duration-150 ease-in-out'
      ),
    });
    def.rule({
      when: (read) => read.get(reducedMotion) === 'reduce',
      style: tw('transition-none'),
    });
    def.rule({
      when: (read) => read.get(checked),
      style: tw('border-primary bg-primary text-primary-foreground'),
    });
    def.rule({
      when: (read) =>
        read.get(hovered) && !read.get(pressed) && !read.get(disabled) && !read.get(focusVisible),
      style: tw(COMMAND_HOVER),
    });
    def.rule({
      when: (read) => read.get(pressed) && !read.get(disabled),
      style: tw(COMMAND_PRESS),
    });

    def.view.material({
      source: { kind: 'in-app-backdrop' },
    });

    // Checked requests a style-fill tint so the on-state stays distinguishable
    // through glass and through the same-state opaque fallback.
    def.rule({
      when: (read) =>
        read.get(props.material) === 'auto' &&
        !read.get(disabled) &&
        !read.get(checked) &&
        !read.get(pressed),
      material: {
        intent: 'liquid-glass',
        variant: 'regular',
        deformation: { kind: 'press', phase: 'rest', contact: 'pointer' },
      },
    });
    def.rule({
      when: (read) =>
        read.get(props.material) === 'auto' &&
        !read.get(disabled) &&
        !read.get(checked) &&
        read.get(pressed),
      material: {
        intent: 'liquid-glass',
        variant: 'regular',
        deformation: { kind: 'press', phase: 'pressed', contact: 'pointer' },
      },
    });
    def.rule({
      when: (read) =>
        read.get(props.material) === 'auto' &&
        !read.get(disabled) &&
        read.get(checked) &&
        !read.get(pressed),
      material: {
        intent: 'liquid-glass',
        variant: 'regular',
        tint: 'style-fill',
        deformation: { kind: 'press', phase: 'rest', contact: 'pointer' },
      },
    });
    def.rule({
      when: (read) =>
        read.get(props.material) === 'auto' &&
        !read.get(disabled) &&
        read.get(checked) &&
        read.get(pressed),
      material: {
        intent: 'liquid-glass',
        variant: 'regular',
        tint: 'style-fill',
        deformation: { kind: 'press', phase: 'pressed', contact: 'pointer' },
      },
    });

    def.rule({
      when: (read) => read.get(focusVisible),
      style: tw(COMMAND_FOCUS),
    });
    def.rule({
      when: (read) => read.get(disabled),
      // No host opacity: the declared fallback stays complete and readable.
      style: tw(COMMAND_BLOCKED),
    });

    return (r) => r.el('div', {}, [r.slot()]);
  },
});

export default switchRoot;
