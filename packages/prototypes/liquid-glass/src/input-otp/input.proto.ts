import type { InputOtpInputExposes, InputOtpInputProps } from '@proto.ui/prototypes-base/input-otp';
import { definePrototype, type RunHandle } from '@proto.ui/core';
import { FIELD_CONTEXT } from '@proto.ui/prototypes-base/field';
import { asInputOtpInput } from '@proto.ui/prototypes-base/input-otp';
import { setupFieldPaint } from '../field-paint';
import { LIQUID_GLASS_INPUT_OTP_VISUAL } from './visual';

export default definePrototype<InputOtpInputProps, InputOtpInputExposes>({
  rootSurface: {
    resolution: { kind: 'declared', tag: 'input' },
    layout: {
      kind: 'explicit',
      targets: {
        react: 'block',
        vue3: 'block',
        vue2: 'block',
        'web-components': 'block',
        gpui: 'box',
        flutter: 'box',
      },
    },
  },
  name: 'liquid-glass-input-otp-input',
  modules: asInputOtpInput.modules,
  setup(def) {
    const inherited = asInputOtpInput();
    const state = inherited.stateHandles!;
    const invalid = def.state.bool('liquidGlassOtpInputInvalid', false);
    const syncInvalid = (run: RunHandle<InputOtpInputProps>) => {
      const next = Boolean(
        run.context.tryRead(LIQUID_GLASS_INPUT_OTP_VISUAL)?.invalid ||
        run.context.tryRead(FIELD_CONTEXT)?.invalid
      );
      if (invalid.get() !== next) invalid.set(next, 'reason: Liquid Glass OTP input invalid');
    };
    def.context.trySubscribe(LIQUID_GLASS_INPUT_OTP_VISUAL, syncInvalid);
    def.context.trySubscribe(FIELD_CONTEXT, syncInvalid);
    def.lifecycle.onCreated(syncInvalid);
    def.lifecycle.onMounted(syncInvalid);
    setupFieldPaint(
      def,
      { focus: state.focusVisible, disabled: state.disabled, invalid },
      'block min-h-12 w-full min-w-0 flex-1 font-sans tabular-nums'
    );
    return inherited.render;
  },
});
