import { definePrototype, tw } from '@proto.ui/core/authoring';
import { asToolbarButton, type ToolbarButtonProps } from '@proto.ui/prototypes-base/toolbar';
import {
  BRUTALIST_DISABLED_TOKENS,
  BRUTALIST_FLAT_MOTION_TOKENS,
  BRUTALIST_FOCUS_TOKENS,
} from '../style';

export type BrutalistToolbarButtonVariant = 'surface' | 'solid' | 'destructive';
export type BrutalistToolbarButtonSize = 'default' | 'sm' | 'icon';

export interface BrutalistToolbarButtonProps extends ToolbarButtonProps {
  variant?: BrutalistToolbarButtonVariant;
  size?: BrutalistToolbarButtonSize;
}

const BUTTON_VARIANTS = ['surface', 'solid', 'destructive'] as const;
const BUTTON_SIZES = ['default', 'sm', 'icon'] as const;

const SIZE_TOKENS: Record<BrutalistToolbarButtonSize, string> = {
  default: 'px-3 py-1.5 text-sm leading-5',
  sm: 'px-2.5 py-1 text-xs leading-4',
  icon: 'size-9 p-0 text-sm leading-5',
};

const toolbarButton = definePrototype({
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
  name: 'brutalist-toolbar-button',
  setup(def) {
    const props = def.props.define({
      variant: { type: 'enum', options: BUTTON_VARIANTS, default: 'surface', empty: 'fallback' },
      size: { type: 'enum', options: BUTTON_SIZES, default: 'default', empty: 'fallback' },
    });

    const { disabled, focusVisible } = asToolbarButton();
    const reducedMotion = def.meta.preference('preference.reducedMotion');

    const hovered = def.state.define<boolean>('brutalistToolbarHovered', {
      initialize: () => false,
    });
    const pressed = def.state.define<boolean>('brutalistToolbarPressed', {
      initialize: () => false,
    });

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
        if (!run.get(disabled)) run.set(pressed, true);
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
        'rounded-base border-2 border-black inline-flex min-w-0 items-center justify-center gap-1.5 font-sans font-medium whitespace-nowrap select-none cursor-pointer outline-none transition-none'
      ),
    });
    def.rule({
      when: (read) => read.get(reducedMotion) === 'no-preference',
      style: tw(BRUTALIST_FLAT_MOTION_TOKENS),
    });

    for (let i = 0; i < BUTTON_SIZES.length; i++) {
      const size = BUTTON_SIZES[i]!;
      def.rule({
        when: (read) => read.get(props.size) === size,
        style: tw(SIZE_TOKENS[size]),
      });
    }

    // Surface variant (default)
    def.rule({
      when: (read) => read.get(props.variant) === 'surface',
      style: tw('bg-secondary-background text-foreground'),
    });
    def.rule({
      when: (read) =>
        read.get(props.variant) === 'surface' &&
        !read.get(disabled) &&
        (read.get(hovered) || read.get(pressed)),
      style: tw('bg-main text-main-foreground'),
    });

    // Solid variant
    def.rule({
      when: (read) => read.get(props.variant) === 'solid',
      style: tw('bg-main text-main-foreground'),
    });
    def.rule({
      when: (read) =>
        read.get(props.variant) === 'solid' &&
        !read.get(disabled) &&
        (read.get(hovered) || read.get(pressed)),
      style: tw('bg-canary text-canary-foreground'),
    });

    // Destructive variant
    def.rule({
      when: (read) => read.get(props.variant) === 'destructive',
      style: tw('bg-destructive text-destructive-foreground'),
    });
    def.rule({
      when: (read) =>
        read.get(props.variant) === 'destructive' &&
        !read.get(disabled) &&
        (read.get(hovered) || read.get(pressed)),
      style: tw('bg-coral text-coral-foreground'),
    });

    // Instant-snap pressed feedback without moving the hit envelope
    def.rule({
      when: (read) => read.get(pressed) && !read.get(disabled),
      style: tw('shadow-[inset_2px_2px_0_0_#000]'),
    });
    def.rule({
      when: (read) => read.get(focusVisible),
      style: tw(`${BRUTALIST_FOCUS_TOKENS} forced-colors-focus-outline`),
    });
    def.rule({
      when: (read) => read.get(disabled),
      style: tw(BRUTALIST_DISABLED_TOKENS),
    });
    return (r) => r.slot();
  },
});

export default toolbarButton;
