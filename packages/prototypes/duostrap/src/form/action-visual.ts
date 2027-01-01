import { tw, type Definition } from '@proto.ui/core/authoring';
import type { FormActionHookResult } from '@proto.ui/prototypes-base/form/submit/proto';
import {
  duostrapButtonRestFill,
  duostrapButtonInteractiveFill,
  duostrapButtonFlatFill,
  duostrapButtonPressedFill,
  duostrapButtonRaised,
  duostrapButtonPressed,
} from '../button/paint';

export type DuostrapFormActionVariant =
  | 'default'
  | 'primary'
  | 'danger'
  | 'success'
  | 'info'
  | 'warning'
  | 'inverse';

export interface DuostrapFormActionProps {
  disabled?: boolean;
  variant?: DuostrapFormActionVariant;
}

const DUOSTRAP_ACTION_VARIANTS = [
  'default',
  'primary',
  'danger',
  'success',
  'info',
  'warning',
  'inverse',
] as const satisfies readonly DuostrapFormActionVariant[];

const DEFAULT_TEXT_BORDER =
  'text-paint-[#333_0_1px_1px_rgb(255_255_255/75%)] border-[rgb(0_0_0/10%)_rgb(0_0_0/10%)_#b3b3b3_rgb(0_0_0/10%)]';
const COLORED_TEXT_BORDER =
  'text-paint-[#fff_0_-1px_0_rgb(0_0_0/25%)] border-[rgb(0_0_0/10%)_rgb(0_0_0/10%)_rgb(0_0_0/25%)_rgb(0_0_0/10%)]';

/** Paint only: Base Form remains the sole action owner. The rules stay in the
 * owning Form directory so source collection sees the borrowed action states. */
export function setupFormActionVisual04(
  def: Definition,
  state: FormActionHookResult,
  defaultVariant: DuostrapFormActionVariant = 'default'
): void {
  const props = def.props.define({
    variant: {
      type: 'enum',
      options: DUOSTRAP_ACTION_VARIANTS,
      default: defaultVariant,
      empty: 'fallback',
    },
  });

  def.rule({
    when: () => true,
    style: tw(
      'inline-flex shrink-0 items-center justify-center rounded-[4px] border px-[12px] py-[4px] font-sans text-[14px] font-normal leading-[20px] text-center align-middle whitespace-nowrap select-none cursor-pointer'
    ),
  });
  def.rule({ when: () => true, style: tw(duostrapButtonRaised) });

  const focused = state.focused;
  for (let i = 0; i < DUOSTRAP_ACTION_VARIANTS.length; i++) {
    const variant = DUOSTRAP_ACTION_VARIANTS[i]!;
    def.rule({
      when: (read) => read.get(props.variant) === variant,
      style: tw(variant === 'default' ? DEFAULT_TEXT_BORDER : COLORED_TEXT_BORDER),
    });
    def.rule({
      when: (read) => read.get(props.variant) === variant && read.get(state.disabled) === false,
      style: tw(duostrapButtonRestFill[variant]),
    });
    def.rule({
      when: (read) =>
        read.get(props.variant) === variant &&
        read.get(state.disabled) === false &&
        (read.get(state.hovered) === true || read.get(focused) === true),
      style: tw(duostrapButtonInteractiveFill[variant]),
    });
    def.rule({
      when: (read) =>
        read.get(props.variant) === variant &&
        read.get(state.disabled) === false &&
        read.get(state.pressed) === true,
      style: tw(duostrapButtonFlatFill[variant], duostrapButtonPressed),
    });
    def.rule({
      when: (read) =>
        read.get(props.variant) === variant &&
        read.get(state.disabled) === false &&
        read.get(state.pressed) === true &&
        (read.get(state.hovered) === true || read.get(focused) === true),
      style: tw(duostrapButtonPressedFill[variant]),
    });
    def.rule({
      when: (read) => read.get(props.variant) === variant && read.get(state.disabled) === true,
      style: tw(duostrapButtonFlatFill[variant], 'opacity-65 cursor-default shadow-none'),
    });
  }

  def.rule({
    when: (read) => read.get(state.focusVisible) === true,
    style: tw(
      'outline-none ring-2 ring-ring ring-offset-2 ring-offset-background forced-colors-focus-outline'
    ),
  });
  // Source background-position .1s linear motion is not supplied by a timer or
  // a generic transition-all token; its neutral projection remains separate.
}
