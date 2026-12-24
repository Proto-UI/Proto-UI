import type { InputOtpInputExposes, InputOtpInputProps } from '@proto.ui/prototypes-base/input-otp';
import { definePrototype, tw, type RunHandle } from '@proto.ui/core';
import { FIELD_CONTEXT } from '@proto.ui/prototypes-base/field';
import { asInputOtpInput } from '@proto.ui/prototypes-base/input-otp';
import {
  FIELD,
  FIELD_DISABLED,
  FIELD_FOCUS,
  FIELD_INVALID,
  FIELD_INVALID_FOCUS,
  FIELD_STRONG,
} from '../content-surface';
import { LIQUID_GLASS_INPUT_OTP_VISUAL } from './visual';

export default definePrototype<InputOtpInputProps, InputOtpInputExposes>({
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
    def.feedback.style.use(
      tw('block min-h-[34px] w-full min-w-0 flex-1 font-sans tabular-nums', FIELD)
    );
    def.rule({
      when: (w) => w.meta('preference.contrast').eq('more'),
      intent: (i) => i.feedback.style.use(tw(FIELD_STRONG)),
    });
    def.rule({
      when: (w) => w.all(w.state(state.focusVisible).eq(true), w.state(invalid).eq(false)),
      intent: (i) => i.feedback.style.use(tw(FIELD_FOCUS)),
    });
    def.rule({
      when: (w) => w.all(w.state(state.focusVisible).eq(false), w.state(invalid).eq(true)),
      intent: (i) => i.feedback.style.use(tw(FIELD_INVALID)),
    });
    def.rule({
      when: (w) => w.all(w.state(state.focusVisible).eq(true), w.state(invalid).eq(true)),
      intent: (i) => i.feedback.style.use(tw(FIELD_INVALID_FOCUS)),
    });
    def.rule({
      when: (w) => w.state(state.disabled).eq(true),
      intent: (i) => i.feedback.style.use(tw(FIELD_DISABLED)),
    });
    return inherited.render;
  },
});
