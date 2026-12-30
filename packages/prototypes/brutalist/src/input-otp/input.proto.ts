import { projectTextControl } from '../field/text-control';
import { useBaseVisual } from '../field/base-projection';
import type { InputOtpInputExposes, InputOtpInputProps } from '@proto.ui/prototypes-base/input-otp';
import { definePrototype, tw } from '@proto.ui/core/authoring';
import { asInputOtpInput } from '@proto.ui/prototypes-base/input-otp';
import { BRUTALIST_FOCUS_TOKENS } from '../style';
import { OTP_INPUT_STYLE, useOtpInputVisual } from './visual';

const prototype = definePrototype({
  name: 'brutalist-input-otp-input',
  setup(def) {
    const inherited = asInputOtpInput();
    def.rule({ when: () => true, style: OTP_INPUT_STYLE });
    const { brutalistOtpInputInvalid: invalid } = useOtpInputVisual().stateHandles!;
    useBaseVisual((base) => {
      base.rule({
        when: (w) =>
          w.all(w.state(inherited.stateHandles!.focusVisible).eq(true), w.state(invalid).eq(false)),
        intent: (i) =>
          i.feedback.style.use(tw(`${BRUTALIST_FOCUS_TOKENS} forced-colors-focus-outline`)),
      });
      base.rule({
        when: (w) => w.state(invalid).eq(true),
        intent: (i) => i.feedback.style.use(tw('border-destructive text-destructive-ink')),
      });
      base.rule({
        when: (w) =>
          w.all(w.state(inherited.stateHandles!.focusVisible).eq(true), w.state(invalid).eq(true)),
        intent: (i) =>
          i.feedback.style.use(
            tw(
              'ring-2 ring-destructive ring-offset-2 ring-offset-background forced-colors-focus-outline'
            )
          ),
      });
      base.rule({
        when: (w) => w.state(inherited.stateHandles!.disabled).eq(true),
        intent: (i) => i.feedback.style.use(tw('opacity-50 cursor-not-allowed shadow-none')),
      });
    });
    return () => null;
  },
});

export default projectTextControl<InputOtpInputProps, InputOtpInputExposes>(
  prototype,
  asInputOtpInput.modules
);
