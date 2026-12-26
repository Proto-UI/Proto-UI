import { tw, type Definition } from '@proto.ui/core/authoring';
import type { AlertDialogCommand } from '@proto.ui/prototypes-base/alert-dialog/authoring';
import {
  duostrapButtonRestFill,
  duostrapButtonInteractiveFill,
  duostrapButtonFlatFill,
  duostrapButtonPressedFill,
  duostrapButtonRaised,
  duostrapButtonPressed,
} from '../button/paint';

const VARIANTS = ['default', 'primary', 'warning', 'danger', 'success', 'info', 'inverse'] as const;

export function setupAlertDialogPaint(
  def: Definition,
  { hovered, pressed, disabled, focused, focusVisible }: AlertDialogCommand,
  defaultVariant: 'default' | 'primary'
) {
  const props = def.props.define({
    variant: { type: 'enum', options: VARIANTS, default: defaultVariant, empty: 'fallback' },
  });
  def.rule({
    when: () => true,
    style: tw(
      'inline-flex shrink-0 items-center justify-center rounded-[4px] border px-[12px] py-[4px] text-[14px] font-normal leading-[20px] select-none cursor-pointer min-w-0 max-w-full whitespace-normal wrap-anywhere',
      duostrapButtonRaised
    ),
  });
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
  const engaged = def.derive('engaged', (read) => read.get(hovered) || read.get(focused));
  for (let i = 0; i < VARIANTS.length; i++) {
    const variant = VARIANTS[i]!;
    def.rule({
      when: (read) =>
        read.get(props.variant) === variant &&
        !read.get(disabled) &&
        !read.get(pressed) &&
        !read.get(engaged),
      style: tw(duostrapButtonRestFill[variant]),
    });
    def.rule({
      when: (read) =>
        read.get(props.variant) === variant &&
        !read.get(disabled) &&
        !read.get(pressed) &&
        read.get(engaged),
      style: tw(duostrapButtonInteractiveFill[variant]),
    });
    def.rule({
      when: (read) =>
        read.get(props.variant) === variant &&
        (read.get(disabled) || (read.get(pressed) && !read.get(engaged))),
      style: tw(duostrapButtonFlatFill[variant]),
    });
    def.rule({
      when: (read) =>
        read.get(props.variant) === variant &&
        !read.get(disabled) &&
        read.get(pressed) &&
        read.get(engaged),
      style: tw(duostrapButtonPressedFill[variant]),
    });
  }
  def.rule({
    when: (read) => read.get(pressed) && !read.get(disabled),
    style: tw(duostrapButtonPressed),
  });
  def.rule({
    when: (read) => read.get(focusVisible),
    style: tw('outline-none ring-2 ring-ring ring-offset-2 ring-offset-background'),
  });
  def.rule({
    when: (read) => read.get(disabled),
    style: tw('opacity-65 pointer-events-none cursor-default shadow-none'),
  });
}
