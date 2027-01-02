import { definePrototype, tw } from '@proto.ui/core/authoring';
import { asInputOtpSlot } from '@proto.ui/prototypes-base/input-otp/slot/proto';
import { setupCodeInvalid } from './visual';

export default definePrototype({
  name: 'duostrap-input-otp-slot',
  setup(def) {
    const { disabled, character, active } = asInputOtpSlot();
    const props = def.props.define({
      invalid: { type: 'boolean', default: false, empty: 'fallback' },
    });
    const inherited = setupCodeInvalid(def);
    const invalid = def.derive<boolean>(
      'duostrapSlotInvalid',
      (read) => read.get(props.invalid) || read.get(inherited)
    );
    const motion = def.meta.preference('preference.reducedMotion');
    def.rule({
      when: () => true,
      style: tw(
        'inline-flex w-[30px] h-[30px] shrink-0 items-center justify-center rounded-[4px] border border-[#ccc] bg-white font-sans text-[14px] leading-[20px] font-normal tabular-nums text-[#555] shadow-[inset_0_1px_1px_rgb(0_0_0/7.5%)] transition-[border,box-shadow] duration-200 ease-linear'
      ),
    });
    def.rule({
      when: (r) => r.get(active) && !r.get(invalid),
      style: tw(
        'border-[rgb(82_168_236/80%)] shadow-[inset_0_1px_1px_rgb(0_0_0/7.5%),0_0_8px_rgb(82_168_236/60%)]'
      ),
    });
    def.rule({ when: (r) => r.get(invalid), style: tw('border-[#953b39] text-[#953b39]') });
    def.rule({
      when: (r) => r.get(invalid) && r.get(active),
      style: tw('shadow-[inset_0_1px_1px_rgb(0_0_0/7.5%),0_0_6px_#d59392]'),
    });
    def.rule({ when: (r) => r.get(disabled), style: tw('bg-[#eee] cursor-not-allowed') });
    def.rule({ when: (r) => r.get(motion) === 'reduce', style: tw('transition-none') });
    return (r) => r.el('div', {}, [r.get(character)]);
  },
});
