import type {
  InputOtpControlExposes,
  InputOtpInputProps,
} from '@proto.ui/prototypes-base/input-otp';
import { definePrototype, tw } from '@proto.ui/core/authoring';
import { asInputOtpControl } from '@proto.ui/prototypes-base/input-otp';
import { projectBase, useBaseVisual, type BaseStyleHandle } from '../field/base-projection';
import { setupInputVisual, duostrapLightControlInvalidPaint } from '../input/visual';

const prototype = definePrototype({
  name: 'duostrap-input-otp-control',
  setup(def) {
    const inherited = asInputOtpControl();
    const binding = inherited.getAsHookHandle!('as-field-control');
    if (binding === undefined)
      throw new Error('[duostrap-input-otp-control] Field binding required.');
    const reducedMotion = def.meta.preference('preference.reducedMotion');
    useBaseVisual((base) => {
      setupInputVisual(
        base,
        { ...inherited.stateHandles!, readOnly: binding.state.fieldReadOnly },
        binding.state.invalid
      );
      base.feedback.style.use(tw('m-0 tabular-nums') as unknown as BaseStyleHandle);
      // Keep this Rule beside its existing public Field binding so the family
      // source collector can retain the emitted invalid selector.
      base.rule({
        when: (w) => w.state(binding.state.invalid).eq(true),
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

export default projectBase<InputOtpInputProps, InputOtpControlExposes>(
  prototype,
  asInputOtpControl.modules
);
