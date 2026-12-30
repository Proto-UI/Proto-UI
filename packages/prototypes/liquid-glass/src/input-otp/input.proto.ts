import type { InputOtpInputExposes, InputOtpInputProps } from '@proto.ui/prototypes-base/input-otp';
import { definePrototype } from '@proto.ui/core/authoring';
import { FIELD_CONTEXT } from '@proto.ui/prototypes-base/field';
import { asInputOtpInput } from '@proto.ui/prototypes-base/input-otp';
import { setupFieldPaint } from '../field-paint';
import { projectBase, useBaseVisual } from '../field/base-projection';
import { LIQUID_GLASS_INPUT_OTP_VISUAL } from './visual';

const prototype = definePrototype({
  name: 'liquid-glass-input-otp-input',
  setup() {
    const inherited = asInputOtpInput();
    const state = inherited.stateHandles!;
    useBaseVisual((base) => {
      const invalid = base.state.bool('liquidGlassOtpInputInvalid', false);
      const syncInvalid: Parameters<typeof base.lifecycle.onCreated>[0] = (run) => {
        const next = Boolean(
          run.context.tryRead(LIQUID_GLASS_INPUT_OTP_VISUAL)?.invalid ||
          run.context.tryRead(FIELD_CONTEXT)?.invalid
        );
        if (invalid.get() !== next) invalid.set(next, 'reason: Liquid Glass OTP input invalid');
      };
      base.context.trySubscribe(LIQUID_GLASS_INPUT_OTP_VISUAL, syncInvalid);
      base.context.trySubscribe(FIELD_CONTEXT, syncInvalid);
      base.lifecycle.onCreated(syncInvalid);
      base.lifecycle.onMounted(syncInvalid);
      setupFieldPaint(
        base,
        { focus: state.focusVisible, disabled: state.disabled, invalid },
        'block min-h-12 w-full min-w-0 flex-1 font-sans tabular-nums'
      );
    });
    // Base keeps the single host-owned physical editor.
    return () => null;
  },
});

export default projectBase<InputOtpInputProps, InputOtpInputExposes>(
  prototype,
  asInputOtpInput.modules
);
