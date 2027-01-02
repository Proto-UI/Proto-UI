import { definePrototype, tw } from '@proto.ui/core/authoring';
import { asInputOtpControl } from '@proto.ui/prototypes-base/input-otp/control/proto';

// Painting the Base editor must not introduce a second OTP value, Field reporter or input.
export default definePrototype({
  name: 'duostrap-input-otp-control',
  setup(def) {
    const { disabled, readOnly, focusVisible, invalid } = asInputOtpControl();
    const motion = def.meta.preference('preference.reducedMotion');
    def.rule({
      when: () => true,
      style: tw(
        'inline-block box-border w-[220px] max-w-full h-[30px] m-0 rounded-[4px] border border-[#ccc] bg-white px-[6px] py-[4px] font-sans text-[14px] font-normal leading-[20px] text-[#555] placeholder:text-muted-foreground align-middle tabular-nums shadow-[inset_0_1px_1px_rgb(0_0_0/7.5%)] outline-none transition-[border,box-shadow] duration-200 ease-linear'
      ),
    });
    def.rule({
      when: (read) => read.get(focusVisible) && !read.get(invalid),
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
      when: (read) => read.get(invalid) && read.get(focusVisible),
      style: tw('shadow-[inset_0_1px_1px_rgb(0_0_0/7.5%),0_0_6px_#d59392]'),
    });
    def.rule({ when: (read) => read.get(motion) === 'reduce', style: tw('transition-none') });
    return (r) => r.nativeControl();
  },
});
