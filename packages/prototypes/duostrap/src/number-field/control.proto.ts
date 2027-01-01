import { definePrototype, tw } from '@proto.ui/core/authoring';
import { asNumberFieldControl } from '@proto.ui/prototypes-base/number-field/control/proto';

// Independently expressed Duostrap design-language projection.
// Base retains all semantics; source attribution: ../../THIRD_PARTY_NOTICES.md.
const numberFieldControl = definePrototype({
  name: 'duostrap-number-field-control',
  setup(def) {
    const { disabled, readOnly, focused, focusVisible, invalid } = asNumberFieldControl();
    def.rule({
      when: () => true,
      style: tw(
        'inline-block box-border max-w-full rounded-[4px] border border-[#ccc] bg-white px-[6px] py-[4px] font-sans text-[14px] font-normal leading-[20px] text-[#555] placeholder:text-muted-foreground align-middle shadow-[inset_0_1px_1px_rgb(0_0_0/7.5%)] outline-none transition-[border,box-shadow] duration-200 ease-linear',
        'h-[30px]',
        'mb-0 w-auto min-w-0 flex-1 tabular-nums'
      ),
    });
    def.rule({
      when: (r) => r.get(focused) && !r.get(invalid),
      style: tw(
        'border-[rgb(82_168_236/80%)] shadow-[inset_0_1px_1px_rgb(0_0_0/7.5%),0_0_8px_rgb(82_168_236/60%)]'
      ),
    });
    def.rule({
      when: (r) => r.get(focusVisible),
      style: tw('forced-colors-focus-outline'),
    });
    def.rule({
      when: (r) => r.get(disabled) || r.get(readOnly),
      style: tw('bg-[#eee] cursor-not-allowed'),
    });
    def.rule({
      when: (r) => r.get(invalid),
      style: tw('border-[#953b39] text-[#953b39]'),
    });
    def.rule({
      when: (r) => r.get(invalid) && r.get(focused),
      style: tw('shadow-[inset_0_1px_1px_rgb(0_0_0/7.5%),0_0_6px_#d59392]'),
    });
    return (r) => r.nativeControl();
  },
});

export default numberFieldControl;
