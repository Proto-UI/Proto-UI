import { definePrototype, tw } from '@proto.ui/core/authoring';
import { asToolbarButton, type ToolbarButtonProps } from '@proto.ui/prototypes-base/toolbar';
import {
  duostrapButtonRestFill,
  duostrapButtonInteractiveFill,
  duostrapButtonFlatFill,
  duostrapButtonPressedFill,
  duostrapButtonRaised,
  duostrapButtonPressed,
} from '../button/paint';

export type DuostrapToolbarButtonVariant =
  | 'default'
  | 'primary'
  | 'warning'
  | 'danger'
  | 'success'
  | 'info'
  | 'inverse';
export type DuostrapToolbarButtonSize = 'default' | 'small' | 'mini';

export interface DuostrapToolbarButtonProps extends ToolbarButtonProps {
  variant?: DuostrapToolbarButtonVariant;
  size?: DuostrapToolbarButtonSize;
}

const BUTTON_VARIANTS = [
  'default',
  'primary',
  'warning',
  'danger',
  'success',
  'info',
  'inverse',
] as const;
const BUTTON_SIZES = ['default', 'small', 'mini'] as const;

const SIZE_TOKENS: Record<DuostrapToolbarButtonSize, string> = {
  default: 'px-[12px] py-[4px] text-[14px] rounded-[4px]',
  small: 'px-[10px] py-[2px] text-[11.9px] rounded-[3px]',
  mini: 'px-[6px] py-[0px] text-[10.5px] rounded-[3px]',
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
  name: 'duostrap-toolbar-button',
  setup(def) {
    const props = def.props.define({
      variant: { type: 'enum', options: BUTTON_VARIANTS, default: 'default', empty: 'fallback' },
      size: { type: 'enum', options: BUTTON_SIZES, default: 'default', empty: 'fallback' },
    });

    const { disabled, focused, focusVisible } = asToolbarButton();
    const reducedMotion = def.meta.preference('preference.reducedMotion');

    const hovered = def.state.define<boolean>('duostrapToolbarHovered', {
      initialize: () => false,
    });
    const pressed = def.state.define<boolean>('duostrapToolbarPressed', {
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
        'inline-flex min-w-0 shrink-0 items-center justify-center border font-normal leading-[20px] whitespace-nowrap select-none cursor-pointer transition-none',
        duostrapButtonRaised
      ),
    });
    def.rule({
      when: (read) =>
        !read.get(disabled) &&
        (read.get(hovered) || read.get(focused)) &&
        read.get(reducedMotion) !== 'reduce',
      style: tw('transition-[background-position] duration-100 ease-linear'),
    });

    for (let i = 0; i < BUTTON_SIZES.length; i++) {
      const size = BUTTON_SIZES[i]!;
      def.rule({
        when: (read) => read.get(props.size) === size,
        style: tw(SIZE_TOKENS[size]),
      });
    }

    def.rule({
      when: (read) => read.get(props.variant) === 'default',
      style: tw(
        'text-paint-[#333_0_1px_1px_rgb(255_255_255/75%)] border-[rgb(0_0_0/10%)_rgb(0_0_0/10%)_#b3b3b3_rgb(0_0_0/10%)]'
      ),
    });
    def.rule({
      when: (read) => read.get(props.variant) !== 'default',
      style: tw(
        'text-paint-[#fff_0_-1px_0_rgb(0_0_0/25%)] border-[rgb(0_0_0/10%)_rgb(0_0_0/10%)_rgb(0_0_0/25%)_rgb(0_0_0/10%)]'
      ),
    });

    for (let i = 0; i < BUTTON_VARIANTS.length; i++) {
      const variant = BUTTON_VARIANTS[i]!;
      def.rule({
        when: (read) =>
          read.get(props.variant) === variant &&
          !read.get(disabled) &&
          !read.get(pressed) &&
          !read.get(focused) &&
          !read.get(hovered),
        style: tw(duostrapButtonRestFill[variant]),
      });
      def.rule({
        when: (read) =>
          read.get(props.variant) === variant &&
          !read.get(disabled) &&
          !read.get(pressed) &&
          (read.get(focused) || read.get(hovered)),
        style: tw(duostrapButtonInteractiveFill[variant]),
      });
      def.rule({
        when: (read) =>
          read.get(props.variant) === variant &&
          (read.get(disabled) || (read.get(pressed) && !read.get(hovered) && !read.get(focused))),
        style: tw(duostrapButtonFlatFill[variant]),
      });
      def.rule({
        when: (read) =>
          read.get(props.variant) === variant &&
          !read.get(disabled) &&
          read.get(pressed) &&
          (read.get(hovered) || read.get(focused)),
        style: tw(duostrapButtonPressedFill[variant]),
      });
    }

    def.rule({
      when: (read) => !read.get(disabled) && read.get(pressed),
      style: tw(duostrapButtonPressed),
    });
    def.rule({
      when: (read) => read.get(focusVisible),
      style: tw(
        'outline-none forced-colors-focus-outline ring-2 ring-ring ring-offset-2 ring-offset-background'
      ),
    });
    def.rule({
      when: (read) => read.get(disabled),
      style: tw('opacity-65 pointer-events-none cursor-default shadow-none'),
    });
    return (r) => r.slot();
  },
});

export default toolbarButton;
