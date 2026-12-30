import type { InputOtpRootExposes } from '@proto.ui/prototypes-base/input-otp';
import { definePrototype, tw } from '@proto.ui/core/authoring';
import { asInputOtpRoot } from '@proto.ui/prototypes-base/input-otp';
import { projectBase } from '../field/base-projection';
import { useDuostrapOtpRootVisual, type DuostrapInputOtpRootProps } from './visual';

const prototype = definePrototype({
  name: 'duostrap-input-otp-root',
  setup(def) {
    const inherited = asInputOtpRoot();
    def.props.define({
      invalid: { type: 'boolean', default: false, empty: 'fallback' },
    });
    // OTP is a Proto extension using the historical text-control vocabulary.
    def.rule({
      when: () => true,
      style: tw(
        'flex min-w-0 flex-wrap items-center gap-[5px] font-sans text-foreground text-[14px] leading-[20px]'
      ),
    });
    useDuostrapOtpRootVisual(inherited.stateHandles!.disabled);
    return (r) => r.el('div', {}, [r.slot()]);
  },
});

export default projectBase<DuostrapInputOtpRootProps, InputOtpRootExposes>(
  prototype,
  asInputOtpRoot.modules
);
