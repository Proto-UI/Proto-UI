import { createContextKey, tw, type Definition, type ReadHandle } from '@proto.ui/core/authoring';
import type { InputOtpRootProps, InputOtpSlotProps } from '@proto.ui/prototypes-base/input-otp';
import { FIELD_CONTEXT } from '@proto.ui/prototypes-base/field/root/proto';

/** The skin adds only its own invalid prop. The Base OTP owner carries disability and selection. */
export const DUOSTRAP_INPUT_OTP_INVALID = createContextKey<boolean>('duostrap-input-otp-invalid');

/** A Base root is also valid inside a Field; neither the Input nor a Slot registers as its Field Control. */
export function setupCodeInvalid(def: Definition) {
  const skin = def.context.consumeOptional(DUOSTRAP_INPUT_OTP_INVALID);
  const field = def.context.consumeOptional(FIELD_CONTEXT);
  return def.derive<boolean>('duostrapCodeInvalid', (read) => {
    const local = read.get(skin);
    const owner = read.get(field);
    return (local.kind === 'some' && local.value) || (owner.kind === 'some' && owner.value.invalid);
  });
}

export function paintCodeEditor(
  def: Definition,
  disabled: ReadHandle<boolean>,
  readOnly: ReadHandle<boolean>,
  focused: ReadHandle<boolean>,
  focusVisible: ReadHandle<boolean>,
  invalid: ReadHandle<boolean>
) {
  const motion = def.meta.preference('preference.reducedMotion');
  def.rule({
    when: () => true,
    style: tw(
      'inline-block box-border w-[220px] max-w-full h-[30px] m-0 rounded-[4px] border border-[#ccc] bg-white px-[6px] py-[4px] font-sans text-[14px] font-normal leading-[20px] text-[#555] placeholder:text-muted-foreground align-middle tabular-nums shadow-[inset_0_1px_1px_rgb(0_0_0/7.5%)] outline-none transition-[border,box-shadow] duration-200 ease-linear'
    ),
  });
  def.rule({
    when: (read) => read.get(focused) && !read.get(invalid),
    style: tw(
      'border-[rgb(82_168_236/80%)] shadow-[inset_0_1px_1px_rgb(0_0_0/7.5%),0_0_8px_rgb(82_168_236/60%)]'
    ),
  });
  def.rule({ when: (read) => read.get(focusVisible), style: tw('forced-colors-focus-outline') });
  def.rule({
    when: (read) => read.get(disabled) || read.get(readOnly),
    style: tw('bg-[#eee] cursor-not-allowed'),
  });
  def.rule({ when: (read) => read.get(invalid), style: tw('border-[#953b39] text-[#953b39]') });
  def.rule({
    when: (read) => read.get(invalid) && read.get(focused),
    style: tw('shadow-[inset_0_1px_1px_rgb(0_0_0/7.5%),0_0_6px_#d59392]'),
  });
  def.rule({ when: (read) => read.get(motion) === 'reduce', style: tw('transition-none') });
}

export type DuostrapInputOtpRootProps = InputOtpRootProps & {
  invalid?: boolean;
};

export type DuostrapInputOtpSlotProps = InputOtpSlotProps & {
  invalid?: boolean;
};
