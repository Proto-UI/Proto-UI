import { tw, type Definition, type ReadHandle } from '@proto.ui/core/authoring';

// Fixed light controls need dark error ink on either page theme. Still used by the 0.3 Select trigger.
export const duostrapLightControlInvalidPaint = 'border-[#953b39] text-[#953b39]';

/** Paint the one existing Base editor without introducing a second Field control or event owner. */
export function paintFieldEditor(
  def: Definition,
  disabled: ReadHandle<boolean>,
  readOnly: ReadHandle<boolean>,
  focused: ReadHandle<boolean>,
  focusVisible: ReadHandle<boolean>,
  invalid: ReadHandle<boolean>
) {
  def.rule({
    when: () => true,
    style: tw(
      'inline-block box-border w-[220px] max-w-full mb-[10px] rounded-[4px] border border-[#ccc] bg-white px-[6px] py-[4px] font-sans text-[14px] font-normal leading-[20px] text-[#555] placeholder:text-muted-foreground align-middle shadow-[inset_0_1px_1px_rgb(0_0_0/7.5%)] outline-none transition-[border,box-shadow] duration-200 ease-linear'
    ),
  });
  def.rule({
    when: (r) => r.get(focused) && !r.get(invalid),
    style: tw(
      'border-[rgb(82_168_236/80%)] shadow-[inset_0_1px_1px_rgb(0_0_0/7.5%),0_0_8px_rgb(82_168_236/60%)]'
    ),
  });
  def.rule({ when: (r) => r.get(focusVisible), style: tw('forced-colors-focus-outline') });
  def.rule({
    when: (r) => r.get(disabled) || r.get(readOnly),
    style: tw('bg-[#eee] cursor-not-allowed'),
  });
  def.rule({ when: (r) => r.get(invalid), style: tw('border-[#953b39] text-[#953b39]') });
  def.rule({
    when: (r) => r.get(invalid) && r.get(focused),
    style: tw('border-[#953b39] shadow-[inset_0_1px_1px_rgb(0_0_0/7.5%),0_0_6px_#d59392]'),
  });
}
