import { definePrototype, tw } from '@proto.ui/core/authoring';
import { asToolbarButton, type ToolbarButtonProps } from '@proto.ui/prototypes-base/toolbar';
import { BAR_FAMILY } from '../held-bar.proto';
import { PANEL_FILL_DESTRUCTIVE_STRONG } from '../overlay-surface';
import { COMMAND_DISABLED, COMMAND_FOCUS, COMMAND_PRESS } from '../interactive-surface';
import { TYPE_FINE_BODY, TYPE_FINE_SMALL, TYPE_FOOTNOTE, TYPE_SUBHEAD } from '../type-scale';

export type LiquidGlassToolbarButtonVariant = 'regular' | 'prominent' | 'destructive';
export type LiquidGlassToolbarButtonSize = 'default' | 'sm' | 'icon';

export interface LiquidGlassToolbarButtonProps extends ToolbarButtonProps {
  variant?: LiquidGlassToolbarButtonVariant;
  size?: LiquidGlassToolbarButtonSize;
}

const BUTTON_VARIANTS = ['regular', 'prominent', 'destructive'] as const;
const BUTTON_SIZES = ['default', 'sm', 'icon'] as const;

// 36px touch controls inside a 44px glass bar (4px inset -> concentric circles/pills).
const SIZE_TOKENS: Record<LiquidGlassToolbarButtonSize, string> = {
  default: `px-3.5 py-2 ${TYPE_SUBHEAD}`,
  sm: `px-2.5 py-1.5 ${TYPE_FOOTNOTE}`,
  icon: `size-9 p-0 ${TYPE_SUBHEAD}`,
};

// 28px pointer controls inside a 36px macOS glass bar.
const FINE_SIZE_TOKENS: Record<LiquidGlassToolbarButtonSize, string> = {
  default: `px-2.5 py-1.5 ${TYPE_FINE_BODY}`,
  sm: `px-2 py-1 ${TYPE_FINE_SMALL}`,
  icon: `size-7 p-0 ${TYPE_FINE_BODY}`,
};

// Child controls inside a Liquid Glass toolbar never declare a nested material
// surface (no glass-on-glass). Prominence uses one primary fill; destructive
// actions stay red text on a quiet fill.
const toolbarButton = definePrototype({
  name: 'liquid-glass-toolbar-button',
  setup(def) {
    const props = def.props.define({
      variant: { type: 'enum', options: BUTTON_VARIANTS, default: 'regular', empty: 'fallback' },
      size: { type: 'enum', options: BUTTON_SIZES, default: 'default', empty: 'fallback' },
    });

    const { disabled, focusVisible } = asToolbarButton();
    const profile = def.meta.preference('preference.controlProfile');
    const reducedMotion = def.meta.preference('preference.reducedMotion');
    const contrast = def.meta.preference('preference.contrast');
    const forcedColors = def.meta.preference('preference.forcedColors');

    const hovered = def.state.define<boolean>('liquidGlassToolbarHovered', {
      initialize: () => false,
    });
    const pressed = def.state.define<boolean>('liquidGlassToolbarPressed', {
      initialize: () => false,
    });

    def.anatomy.claim(BAR_FAMILY, { role: 'part' });

    const clearPointer = def.action('clearPointer', (run) => {
      run.set(hovered, false);
      run.set(pressed, false);
    });
    const clearOnDisabled = def.action('clearOnDisabled', (run) => {
      if (run.get(disabled)) {
        run.set(hovered, false);
        run.set(pressed, false);
      }
    });

    def.event.on(
      'pointer.enter',
      def.action('onPointerEnter', (run) => {
        if (!run.get(disabled)) run.set(hovered, true);
      })
    );
    def.event.on('pointer.leave', clearPointer);
    def.event.on('pointer.cancel', clearPointer);
    def.event.on(
      'pointer.down',
      def.action('onPointerDown', (run) => {
        if (run.get(disabled)) return;
        run.set(pressed, true);
        const bars = run.anatomy.order.partsOf(BAR_FAMILY, 'root');
        if (bars.length > 0) bars.at(0).call('hold');
      })
    );
    def.event.on(
      'pointer.up',
      def.action('onPointerUp', (run) => {
        run.set(pressed, false);
      })
    );
    def.lifecycle.onUnmounted(clearPointer);
    def.observe(disabled, clearOnDisabled);

    def.rule({
      when: () => true,
      style: tw(
        'rounded-full box-border shrink-0 inline-flex min-w-0 items-center justify-center gap-1.5 font-sans font-medium whitespace-nowrap select-none cursor-pointer outline-none transition-all'
      ),
    });
    def.rule({
      when: (read) => read.get(reducedMotion) === 'reduce',
      style: tw('transition-none'),
    });

    for (let i = 0; i < BUTTON_SIZES.length; i++) {
      const size = BUTTON_SIZES[i]!;
      def.rule({
        when: (read) => read.get(props.size) === size && read.get(profile) !== 'fine',
        style: tw(SIZE_TOKENS[size]),
      });
      def.rule({
        when: (read) => read.get(props.size) === size && read.get(profile) === 'fine',
        style: tw(FINE_SIZE_TOKENS[size]),
      });
    }

    // Regular borderless command
    def.rule({
      when: (read) => read.get(props.variant) === 'regular',
      style: tw('bg-transparent text-secondary-foreground'),
    });
    def.rule({
      when: (read) =>
        read.get(props.variant) === 'regular' &&
        !read.get(disabled) &&
        read.get(hovered) &&
        !read.get(pressed),
      style: tw('bg-fill text-foreground'),
    });
    def.rule({
      when: (read) =>
        read.get(props.variant) === 'regular' && !read.get(disabled) && read.get(pressed),
      style: tw('bg-fill-pressed text-foreground'),
    });

    // A held command of Apple's bar group fades to this at once and the light of the group shows.
    // People who ask for more contrast keep the fill instead.
    def.rule({
      when: (read) =>
        read.get(props.variant) === 'regular' &&
        !read.get(disabled) &&
        read.get(pressed) &&
        read.get(contrast) !== 'more' &&
        read.get(forcedColors) !== 'active',
      style: tw('bg-transparent opacity-[0.14] transition-none'),
    });

    // One primary fill per view
    def.rule({
      when: (read) =>
        read.get(props.variant) === 'prominent' &&
        !read.get(disabled) &&
        read.get(contrast) !== 'more',
      style: tw('bg-primary text-primary-foreground shadow-xs'),
    });
    def.rule({
      when: (read) =>
        read.get(props.variant) === 'prominent' &&
        !read.get(disabled) &&
        read.get(contrast) === 'more',
      style: tw('bg-primary-strong text-strong-foreground shadow-xs'),
    });
    def.rule({
      when: (read) =>
        read.get(props.variant) === 'prominent' &&
        !read.get(disabled) &&
        read.get(hovered) &&
        !read.get(pressed) &&
        read.get(contrast) !== 'more',
      style: tw('bg-primary/90 shadow-sm'),
    });
    def.rule({
      when: (read) =>
        read.get(props.variant) === 'prominent' &&
        !read.get(disabled) &&
        read.get(pressed) &&
        read.get(contrast) !== 'more',
      style: tw('bg-primary/80 shadow-none'),
    });
    def.rule({
      when: (read) =>
        read.get(props.variant) === 'prominent' &&
        !read.get(disabled) &&
        read.get(pressed) &&
        read.get(contrast) === 'more',
      style: tw('bg-primary-strong/80 shadow-none'),
    });

    // Destructive: red text on a quiet fill, never a solid red button.
    def.rule({
      when: (read) => read.get(props.variant) === 'destructive',
      style: tw('bg-transparent text-destructive-ink'),
    });
    def.rule({
      when: (read) =>
        read.get(props.variant) === 'destructive' &&
        !read.get(disabled) &&
        read.get(hovered) &&
        !read.get(pressed),
      style: tw('bg-fill text-destructive-ink'),
    });
    def.rule({
      when: (read) =>
        read.get(props.variant) === 'destructive' && !read.get(disabled) && read.get(pressed),
      style: tw('bg-fill-pressed text-destructive-ink'),
    });
    def.rule({
      when: (read) =>
        read.get(props.variant) === 'destructive' &&
        !read.get(disabled) &&
        (read.get(hovered) || read.get(pressed)) &&
        read.get(contrast) === 'more',
      style: tw(PANEL_FILL_DESTRUCTIVE_STRONG),
    });

    def.rule({
      when: (read) =>
        read.get(pressed) && !read.get(disabled) && read.get(props.variant) !== 'prominent',
      style: tw(COMMAND_PRESS),
    });
    def.rule({
      when: (read) => read.get(focusVisible),
      style: tw(COMMAND_FOCUS),
    });
    def.rule({
      when: (read) => read.get(disabled) && read.get(props.variant) !== 'prominent',
      style: tw(COMMAND_DISABLED, 'bg-transparent text-disabled-foreground'),
    });
    def.rule({
      when: (read) => read.get(disabled) && read.get(props.variant) === 'prominent',
      style: tw(COMMAND_DISABLED, 'bg-disabled-fill text-disabled-fill-foreground'),
    });
    return (r) => r.el('div', {}, [r.slot()]);
  },
});

export default toolbarButton;
