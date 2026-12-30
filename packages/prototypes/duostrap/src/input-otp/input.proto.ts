import type { InputOtpInputExposes, InputOtpInputProps } from '@proto.ui/prototypes-base/input-otp';
import { definePrototype, tw } from '@proto.ui/core/authoring';
import { asInputOtpInput } from '@proto.ui/prototypes-base/input-otp';
import { projectBase, useBaseVisual, type BaseStyleHandle } from '../field/base-projection';
import { duostrapLightControlInvalidPaint, setupInputVisual } from '../input/visual';
import { useDuostrapOtpInputVisual } from './visual';

const prototype = definePrototype({
  name: 'duostrap-input-otp-input',
  setup(def) {
    const inherited = asInputOtpInput();
    const { duostrapOtpInputInvalid: invalid } = useDuostrapOtpInputVisual().stateHandles!;
    const reducedMotion = def.meta.preference('preference.reducedMotion');
    useBaseVisual((base) => {
      setupInputVisual(base, inherited.stateHandles!, invalid);
      base.feedback.style.use(tw('m-0 tabular-nums') as unknown as BaseStyleHandle);
      base.rule({
        when: (w) => w.state(invalid).eq(true),
        intent: (i) =>
          i.feedback.style.use(tw(duostrapLightControlInvalidPaint) as unknown as BaseStyleHandle),
      });
    });
    def.rule({
      when: (read) => read.get(reducedMotion) === 'reduce',
      style: tw('transition-none'),
    });
    return () => null;
  },
});

export default projectBase<InputOtpInputProps, InputOtpInputExposes>(
  prototype,
  asInputOtpInput.modules
);
