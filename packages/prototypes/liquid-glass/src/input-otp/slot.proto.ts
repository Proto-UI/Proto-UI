import type { InputOtpSlotExposes } from '@proto.ui/prototypes-base/input-otp';
import { definePrototype, tw, type RunHandle } from '@proto.ui/core';
import { FIELD_CONTEXT } from '@proto.ui/prototypes-base/field';
import { asInputOtpSlot, INPUT_OTP_CONTEXT } from '@proto.ui/prototypes-base/input-otp';
import {
  FIELD,
  FIELD_DISABLED,
  FIELD_FOCUS,
  FIELD_INVALID,
  FIELD_INVALID_FOCUS,
  FIELD_STRONG,
} from '../content-surface';
import { LIQUID_GLASS_INPUT_OTP_VISUAL, type LiquidGlassInputOtpSlotProps } from './visual';

export default definePrototype<LiquidGlassInputOtpSlotProps, InputOtpSlotExposes>({
  name: 'liquid-glass-input-otp-slot',
  modules: asInputOtpSlot.modules,
  setup(def) {
    const inherited = asInputOtpSlot();
    def.props.define({
      invalid: { type: 'boolean', empty: 'fallback' },
    });
    def.props.setDefaults({ invalid: false });
    const invalid = def.state.bool('liquidGlassOtpSlotInvalid', false);
    const disabled = def.state.bool('liquidGlassOtpSlotDisabled', false);
    const syncVisual = (run: RunHandle<LiquidGlassInputOtpSlotProps>) => {
      const visual = run.context.tryRead(LIQUID_GLASS_INPUT_OTP_VISUAL);
      const otp = run.context.read(INPUT_OTP_CONTEXT);
      const field = run.context.tryRead(FIELD_CONTEXT);
      invalid.set(
        Boolean(run.props.get().invalid || visual?.invalid || field?.invalid),
        'reason: Liquid Glass OTP slot invalid'
      );
      disabled.set(
        Boolean(otp.disabled || visual?.disabled),
        'reason: Liquid Glass OTP slot disabled'
      );
    };
    def.context.trySubscribe(LIQUID_GLASS_INPUT_OTP_VISUAL, syncVisual);
    def.context.subscribe(INPUT_OTP_CONTEXT, syncVisual);
    def.context.trySubscribe(FIELD_CONTEXT, syncVisual);
    def.props.watch(['invalid'], syncVisual);
    def.lifecycle.onCreated(syncVisual);
    def.lifecycle.onMounted(syncVisual);
    def.lifecycle.onUpdated(syncVisual);
    const { active } = inherited.stateHandles!;
    def.feedback.style.use(
      tw(
        'relative inline-flex shrink-0 items-center justify-center font-sans tabular-nums',
        FIELD,
        'h-12 w-10 px-0 rounded-[12px]'
      )
    );
    def.rule({
      when: (w) => w.meta('preference.contrast').eq('more'),
      intent: (i) => i.feedback.style.use(tw(FIELD_STRONG)),
    });
    def.rule({
      when: (w) => w.all(w.state(active).eq(true), w.state(invalid).eq(false)),
      intent: (i) => i.feedback.style.use(tw(FIELD_FOCUS)),
    });
    def.rule({
      when: (w) => w.all(w.state(active).eq(false), w.state(invalid).eq(true)),
      intent: (i) => i.feedback.style.use(tw(FIELD_INVALID)),
    });
    def.rule({
      when: (w) => w.all(w.state(active).eq(true), w.state(invalid).eq(true)),
      intent: (i) => i.feedback.style.use(tw(FIELD_INVALID_FOCUS)),
    });
    def.rule({
      when: (w) => w.state(disabled).eq(true),
      intent: (i) => i.feedback.style.use(tw(FIELD_DISABLED)),
    });
    return inherited.render;
  },
});
