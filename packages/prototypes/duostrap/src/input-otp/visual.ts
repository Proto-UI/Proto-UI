import {
  createContextKey,
  defineHook,
  type RunHandle,
  type State,
} from '@proto.ui/core';
import { FIELD_CONTEXT } from '@proto.ui/prototypes-base/field';
import {
  INPUT_OTP_CONTEXT,
  type InputOtpInputProps,
  type InputOtpRootProps,
  type InputOtpSlotProps,
} from '@proto.ui/prototypes-base/input-otp';

export const DUOSTRAP_INPUT_OTP_VISUAL = createContextKey<{
  disabled: boolean;
  invalid: boolean;
}>('duostrap-input-otp-visual');

export type DuostrapInputOtpRootProps = InputOtpRootProps & {
  invalid?: boolean;
};

export type DuostrapInputOtpSlotProps = InputOtpSlotProps & {
  invalid?: boolean;
};

// Base OTP 和 Field 仍发布 Core Context。合并视觉状态时保留原有订阅和优先级。
export const useDuostrapOtpRootVisual = defineHook<
  DuostrapInputOtpRootProps,
  {},
  {},
  State<boolean>
>({
  name: 'duostrap-otp-root-visual',
  setup(def, rootDisabled) {
    def.context.provide(DUOSTRAP_INPUT_OTP_VISUAL, { disabled: false, invalid: false });
    const syncVisual = (run: RunHandle<DuostrapInputOtpRootProps>) => {
      const p = run.props.get();
      const field = run.context.tryRead(FIELD_CONTEXT);
      const disabled =
        Boolean(p.disabled) || Boolean(field?.disabled) || rootDisabled.get();
      const invalid = Boolean(p.invalid) || Boolean(field?.invalid);
      const prev = run.context.read(DUOSTRAP_INPUT_OTP_VISUAL);
      if (prev.disabled !== disabled || prev.invalid !== invalid) {
        run.context.update(DUOSTRAP_INPUT_OTP_VISUAL, { disabled, invalid });
      }
    };
    def.context.subscribe(DUOSTRAP_INPUT_OTP_VISUAL);
    def.context.trySubscribe(FIELD_CONTEXT, syncVisual);
    def.lifecycle.onCreated(syncVisual);
    def.lifecycle.onMounted(syncVisual);
    def.props.watch(['disabled', 'invalid'], syncVisual);
  },
});

export const useDuostrapOtpInputVisual = defineHook<
  InputOtpInputProps,
  {},
  { state: { duostrapOtpInputInvalid: State<boolean> } }
>({
  name: 'duostrap-otp-input-visual',
  setup(def) {
    const invalid = def.state.bool('duostrapOtpInputInvalid', false);
    const syncInvalid = (run: RunHandle<InputOtpInputProps>) => {
      const next =
        Boolean(run.context.tryRead(DUOSTRAP_INPUT_OTP_VISUAL)?.invalid) ||
        Boolean(run.context.tryRead(FIELD_CONTEXT)?.invalid);
      if (invalid.get() !== next) invalid.set(next, 'reason: Duostrap OTP input invalid');
    };
    def.context.trySubscribe(DUOSTRAP_INPUT_OTP_VISUAL, syncInvalid);
    def.context.trySubscribe(FIELD_CONTEXT, syncInvalid);
    def.lifecycle.onCreated(syncInvalid);
    def.lifecycle.onMounted(syncInvalid);
  },
});

export const useDuostrapOtpSlotVisual = defineHook<
  DuostrapInputOtpSlotProps,
  {},
  {
    state: {
      duostrapOtpSlotInvalid: State<boolean>;
      duostrapOtpSlotDisabled: State<boolean>;
    };
  }
>({
  name: 'duostrap-otp-slot-visual',
  setup(def) {
    const invalid = def.state.bool('duostrapOtpSlotInvalid', false);
    const disabled = def.state.bool('duostrapOtpSlotDisabled', false);
    const syncVisual = (run: RunHandle<DuostrapInputOtpSlotProps>) => {
      const visual = run.context.tryRead(DUOSTRAP_INPUT_OTP_VISUAL);
      const otp = run.context.read(INPUT_OTP_CONTEXT);
      const field = run.context.tryRead(FIELD_CONTEXT);
      invalid.set(
        Boolean(run.props.get().invalid) || Boolean(visual?.invalid) || Boolean(field?.invalid),
        'reason: Duostrap OTP slot invalid'
      );
      disabled.set(
        Boolean(otp.disabled) || Boolean(visual?.disabled),
        'reason: Duostrap OTP slot disabled'
      );
    };
    def.context.trySubscribe(DUOSTRAP_INPUT_OTP_VISUAL, syncVisual);
    def.context.subscribe(INPUT_OTP_CONTEXT, syncVisual);
    def.context.trySubscribe(FIELD_CONTEXT, syncVisual);
    def.props.watch(['invalid'], syncVisual);
    def.lifecycle.onCreated(syncVisual);
    def.lifecycle.onMounted(syncVisual);
    def.lifecycle.onUpdated(syncVisual);
  },
});
