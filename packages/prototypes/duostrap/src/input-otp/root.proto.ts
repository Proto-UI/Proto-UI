import { definePrototype, tw } from '@proto.ui/core/authoring';
import { asInputOtpRoot } from '@proto.ui/prototypes-base/input-otp/root/proto';
import { DUOSTRAP_INPUT_OTP_INVALID } from './visual';

export default definePrototype({
  name: 'duostrap-input-otp-root',
  setup(def) {
    const { invalid } = asInputOtpRoot();
    const props = def.props.define({
      invalid: { type: 'boolean', default: false, empty: 'fallback' },
    });
    def.context.provide(
      DUOSTRAP_INPUT_OTP_INVALID,
      (read) => read.get(props.invalid) || read.get(invalid)
    );
    def.rule({
      when: () => true,
      style: tw(
        'flex min-w-0 flex-wrap items-center gap-[5px] font-sans text-foreground text-[14px] leading-[20px]'
      ),
    });
    return (r) => r.el('div', {}, [r.slot()]);
  },
});
