import { createContextKey, defineHook, type State, type RunHandle } from '@proto.ui/core';
import { tw } from '@proto.ui/core/authoring';
import { FIELD_CONTEXT } from '@proto.ui/prototypes-base/field';
import {
  INPUT_OTP_CONTEXT,
  type InputOtpInputProps,
  type InputOtpRootProps,
  type InputOtpSlotProps,
} from '@proto.ui/prototypes-base/input-otp';

export const BRUTALIST_INPUT_OTP_VISUAL = createContextKey<{
  disabled: boolean;
  invalid: boolean;
}>('brutalist-input-otp-visual');

export type BrutalistInputOtpRootProps = InputOtpRootProps & {
  invalid?: boolean;
};

export type BrutalistInputOtpSlotProps = InputOtpSlotProps & {
  invalid?: boolean;
};

// Base OTP 和 Field 仍发布 Core Context。合并视觉状态时保留原有订阅和优先级。
export const useOtpInputVisual = defineHook<
  InputOtpInputProps,
  {},
  { state: { brutalistOtpInputInvalid: State<boolean> } }
>({
  name: 'brutalist-otp-input-visual',
  setup(def) {
    const invalid = def.state.bool('brutalistOtpInputInvalid', false);
    const sync = (run: RunHandle<InputOtpInputProps>) => {
      const next =
        Boolean(run.context.tryRead(BRUTALIST_INPUT_OTP_VISUAL)?.invalid) ||
        Boolean(run.context.tryRead(FIELD_CONTEXT)?.invalid);
      if (invalid.get() !== next) invalid.set(next, 'reason: Brutalist OTP input invalid');
    };
    def.context.trySubscribe(BRUTALIST_INPUT_OTP_VISUAL, sync);
    def.context.trySubscribe(FIELD_CONTEXT, sync);
    def.lifecycle.onCreated(sync);
    def.lifecycle.onMounted(sync);
  },
});

export const useOtpSlotVisual = defineHook<
  BrutalistInputOtpSlotProps,
  {},
  { state: { brutalistOtpSlotInvalid: State<boolean>; brutalistOtpSlotDisabled: State<boolean> } }
>({
  name: 'brutalist-otp-slot-visual',
  setup(def) {
    const invalid = def.state.bool('brutalistOtpSlotInvalid', false);
    const disabled = def.state.bool('brutalistOtpSlotDisabled', false);
    const sync = (run: RunHandle<BrutalistInputOtpSlotProps>) => {
      const visual = run.context.tryRead(BRUTALIST_INPUT_OTP_VISUAL);
      const field = run.context.tryRead(FIELD_CONTEXT);
      invalid.set(
        Boolean(run.props.get().invalid) || Boolean(visual?.invalid) || Boolean(field?.invalid),
        'reason: Brutalist OTP slot invalid'
      );
      disabled.set(
        run.context.read(INPUT_OTP_CONTEXT).disabled || Boolean(visual?.disabled),
        'reason: Brutalist OTP slot disabled'
      );
    };
    def.context.trySubscribe(BRUTALIST_INPUT_OTP_VISUAL, sync);
    def.context.subscribe(INPUT_OTP_CONTEXT, sync);
    def.context.trySubscribe(FIELD_CONTEXT, sync);
    def.props.watch(['invalid'], sync);
    def.lifecycle.onCreated(sync);
    def.lifecycle.onMounted(sync);
    def.lifecycle.onUpdated(sync);
  },
});

export const OTP_ROOT_STYLE = tw(
  'flex w-full min-w-0 flex-wrap items-center gap-2 font-sans font-medium text-foreground'
);
export const OTP_SLOT_STYLE = tw(
  'relative inline-flex size-10 shrink-0 items-center justify-center rounded-base border-2 border-border bg-secondary-background shadow-[2px_2px_0_0_var(--pui-border)] font-sans text-sm leading-5 font-medium tabular-nums text-foreground outline-none'
);
export const OTP_INPUT_STYLE = tw(
  'block min-h-10 min-w-0 flex-1 rounded-base border-2 border-border bg-secondary-background shadow-[2px_2px_0_0_var(--pui-border)] px-3 py-2 font-sans text-sm leading-5 font-medium tabular-nums text-foreground placeholder:text-muted-foreground outline-none'
);

export const useOtpRootVisual = defineHook<BrutalistInputOtpRootProps, {}, {}, State<boolean>>({
  name: 'brutalist-otp-root-visual',
  setup(def, rootDisabled) {
    def.context.provide(BRUTALIST_INPUT_OTP_VISUAL, { disabled: false, invalid: false });
    const syncVisual = (run: RunHandle<BrutalistInputOtpRootProps>) => {
      const p = run.props.get();
      const field = run.context.tryRead(FIELD_CONTEXT);
      const disabled = Boolean(p.disabled) || Boolean(field?.disabled) || rootDisabled.get();
      const invalid = Boolean(p.invalid) || Boolean(field?.invalid);
      const prev = run.context.read(BRUTALIST_INPUT_OTP_VISUAL);
      if (prev.disabled !== disabled || prev.invalid !== invalid) {
        run.context.update(BRUTALIST_INPUT_OTP_VISUAL, { disabled, invalid });
      }
    };
    def.context.subscribe(BRUTALIST_INPUT_OTP_VISUAL);
    def.context.trySubscribe(FIELD_CONTEXT, syncVisual);
    def.lifecycle.onCreated(syncVisual);
    def.lifecycle.onMounted(syncVisual);
    def.props.watch(['disabled', 'invalid'], syncVisual);
  },
});
