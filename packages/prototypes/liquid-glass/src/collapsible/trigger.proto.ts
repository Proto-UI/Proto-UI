import { definePrototype, tw } from '@proto.ui/core/authoring';
import { asCollapsibleTrigger } from '@proto.ui/prototypes-base/collapsible';
import {
  COMMAND_DISABLED,
  COMMAND_FOCUS,
  COMMAND_HOVER,
  COMMAND_PRESS,
} from '../interactive-surface';

const VARIANT_OPTIONS = ['regular', 'prominent'] as const;
const MATERIAL_OPTIONS = ['auto', 'opaque'] as const;

// P-LIQUID-GLASS-COLLAPSIBLE-TRIGGER-BASE-INHERITANCE: Base is the only semantic owner.
// Explicit optical intent uses the shared material owner; never substitute adaptive CSS blur.
const collapsibleTrigger = definePrototype({
  name: 'liquid-glass-collapsible-trigger',
  setup(def) {
    const { expanded, hovered, pressed, focusVisible, disabled } = asCollapsibleTrigger();
    const props = def.props.define({
      variant: {
        type: 'enum',
        options: VARIANT_OPTIONS,
        empty: 'fallback',
        default: 'regular',
      },
      material: {
        type: 'enum',
        options: MATERIAL_OPTIONS,
        empty: 'fallback',
        default: 'auto',
      },
    });

    // P-LIQUID-GLASS-COLLAPSIBLE-TRIGGER-MATERIAL-INTENT: one owned slot,
    // complete opaque style fallback, and no adaptive/native-blur substitution.
    def.view.material({
      source: { kind: 'in-app-backdrop' },
    });
    def.rule({
      when: (read) =>
        !read.get(pressed) &&
        !read.get(disabled) &&
        read.get(props.material) === 'auto' &&
        read.get(props.variant) === 'regular',
      material: {
        intent: 'liquid-glass',
        deformation: {
          kind: 'press',
          phase: 'rest',
          contact: 'pointer',
        },
      },
    });
    def.rule({
      when: (read) =>
        read.get(pressed) &&
        !read.get(disabled) &&
        read.get(props.material) === 'auto' &&
        read.get(props.variant) === 'regular',
      material: {
        intent: 'liquid-glass',
        deformation: {
          kind: 'press',
          phase: 'pressed',
          contact: 'pointer',
        },
      },
    });
    def.rule({
      when: (read) =>
        !read.get(pressed) &&
        !read.get(disabled) &&
        read.get(props.material) === 'auto' &&
        read.get(props.variant) === 'prominent',
      material: {
        intent: 'liquid-glass',
        tint: 'style-fill',
        deformation: {
          kind: 'press',
          phase: 'rest',
          contact: 'pointer',
        },
      },
    });
    def.rule({
      when: (read) =>
        read.get(pressed) &&
        !read.get(disabled) &&
        read.get(props.material) === 'auto' &&
        read.get(props.variant) === 'prominent',
      material: {
        intent: 'liquid-glass',
        tint: 'style-fill',
        deformation: {
          kind: 'press',
          phase: 'pressed',
          contact: 'pointer',
        },
      },
    });

    // P-LIQUID-GLASS-COLLAPSIBLE-TRIGGER-VISUAL-SAFETY: no fixed width/height or clipped long label.
    // Optical withdrawal must expose the final opaque pair immediately; a
    // color transition would interpolate through transparent fallback paint.
    def.rule({
      when: () => true,
      style: tw(
        'min-w-0 max-w-full text-foreground wrap-anywhere whitespace-break-spaces text-left cursor-pointer select-none inline-flex items-center justify-start gap-2 rounded-xl border border-border bg-secondary px-5 py-3 text-sm font-medium shadow-sm transition-shadow'
      ),
    });
    def.rule({
      when: (read) => read.get(props.variant) === 'prominent',
      style: tw('border-primary bg-primary text-primary-foreground shadow-md'),
    });
    def.rule({
      when: (read) => read.get(expanded) && !read.get(disabled),
      style: tw('font-semibold'),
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
    def.rule({
      when: (read) => read.get(focusVisible),
      style: tw(COMMAND_FOCUS),
    });
    def.rule({
      when: (read) => read.get(disabled),
      // Withdraw an in-flight enabled shadow transition with the disabled paint.
      style: tw(COMMAND_DISABLED, 'transition-none'),
    });
    return (r) => r.el('div', {}, [r.slot()]);
  },
});

export default collapsibleTrigger;
