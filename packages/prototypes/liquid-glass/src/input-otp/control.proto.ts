import type {
  InputOtpControlExposes,
  InputOtpInputProps,
} from '@proto.ui/prototypes-base/input-otp';
import { definePrototype, tw } from '@proto.ui/core';
import { asInputOtpControl } from '@proto.ui/prototypes-base/input-otp';
import {
  FIELD,
  FIELD_DISABLED,
  FIELD_FOCUS,
  FIELD_INVALID,
  FIELD_INVALID_FOCUS,
  FIELD_STRONG,
} from '../content-surface';

export default definePrototype<InputOtpInputProps, InputOtpControlExposes>({
  name: 'liquid-glass-input-otp-control',
  modules: asInputOtpControl.modules,
  setup(def) {
    const inherited = asInputOtpControl();
    const state = inherited.stateHandles!;
    const binding = inherited.getAsHookHandle?.('as-field-control');
    def.feedback.style.use(
      tw('block min-h-[34px] w-full min-w-0 flex-1 font-sans tabular-nums', FIELD)
    );
    def.rule({
      when: (w) => w.meta('preference.contrast').eq('more'),
      intent: (i) => i.feedback.style.use(tw(FIELD_STRONG)),
    });
    if (binding) {
      def.rule({
        when: (w) =>
          w.all(w.state(state.focusVisible).eq(true), w.state(binding.state.invalid).eq(false)),
        intent: (i) => i.feedback.style.use(tw(FIELD_FOCUS)),
      });
      def.rule({
        when: (w) =>
          w.all(w.state(state.focusVisible).eq(false), w.state(binding.state.invalid).eq(true)),
        intent: (i) => i.feedback.style.use(tw(FIELD_INVALID)),
      });
      def.rule({
        when: (w) =>
          w.all(w.state(state.focusVisible).eq(true), w.state(binding.state.invalid).eq(true)),
        intent: (i) => i.feedback.style.use(tw(FIELD_INVALID_FOCUS)),
      });
    } else {
      def.rule({
        when: (w) => w.state(state.focusVisible).eq(true),
        intent: (i) => i.feedback.style.use(tw(FIELD_FOCUS)),
      });
    }
    def.rule({
      when: (w) => w.state(state.disabled).eq(true),
      intent: (i) => i.feedback.style.use(tw(FIELD_DISABLED)),
    });
    return inherited.render;
  },
});
