import { tw } from '@proto.ui/core/authoring';
import { FIELD_CONTEXT } from '@proto.ui/prototypes-base/field';
import { INPUT_OTP_CONTEXT } from '@proto.ui/prototypes-base/input-otp';
import { BRUTALIST_FOCUS_TOKENS } from '../style';
import { useBaseStyles } from '../field/base-projection';
import { createContextKey, defineHook, type State, type RunHandle } from '@proto.ui/core';
import type { InputOtpRootProps, InputOtpSlotProps } from '@proto.ui/prototypes-base/input-otp';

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
export const useOtpVisual = defineHook<BrutalistInputOtpSlotProps, {}, { state: { invalid: State<boolean>; disabled: State<boolean> } }, 'input' | 'slot'>({
  name: 'brutalist-otp-visual',
  setup(def, part) {
    const invalid = def.state.bool('invalid', false);
    const disabled = def.state.bool('disabled', false);
    const sync = (run: RunHandle<BrutalistInputOtpSlotProps>) => {
      const visual = run.context.tryRead(BRUTALIST_INPUT_OTP_VISUAL);
      const field = run.context.tryRead(FIELD_CONTEXT);
      invalid.set(Boolean((part === 'slot' && run.props.get().invalid) || visual?.invalid || field?.invalid), 'reason: Brutalist OTP invalid');
      if (part === 'slot') disabled.set(Boolean(run.context.read(INPUT_OTP_CONTEXT).disabled || visual?.disabled), 'reason: Brutalist OTP slot disabled');
    };
    def.context.trySubscribe(BRUTALIST_INPUT_OTP_VISUAL, sync);
    def.context.trySubscribe(FIELD_CONTEXT, sync);
    if (part === 'slot') {
      def.context.subscribe(INPUT_OTP_CONTEXT, sync);
      def.props.watch(['invalid'], sync);
      def.lifecycle.onUpdated(sync);
    }
    def.lifecycle.onCreated(sync);
    def.lifecycle.onMounted(sync);
  },
});

export const OTP_INPUT_STYLE = tw('block min-h-10 min-w-0 flex-1 rounded-base border-2 border-border bg-secondary-background shadow-[2px_2px_0_0_var(--pui-border)] px-3 py-2 font-sans text-sm leading-5 font-medium tabular-nums text-foreground placeholder:text-muted-foreground outline-none');

export function useOtpInputStyles(state: { focusVisible: State<boolean>; disabled: State<boolean> }, invalid?: State<boolean>) {
  useBaseStyles([
    {
      when: (w) => invalid ? w.all(w.state(state.focusVisible).eq(true), w.state(invalid).eq(false)) : w.state(state.focusVisible).eq(true),
      style: tw(`${BRUTALIST_FOCUS_TOKENS} forced-colors-focus-outline`),
    },
    invalid && { when: (w) => w.state(invalid).eq(true), style: tw('border-destructive text-destructive-ink') },
    invalid && {
      when: (w) => w.all(w.state(state.focusVisible).eq(true), w.state(invalid).eq(true)),
      style: tw('ring-2 ring-destructive ring-offset-2 ring-offset-background forced-colors-focus-outline'),
    },
    { when: (w) => w.state(state.disabled).eq(true), style: tw('opacity-50 cursor-not-allowed shadow-none') },
  ]);
}

export const useOtpRootVisual = defineHook<BrutalistInputOtpRootProps, {}, {}, State<boolean>>({
  name: 'brutalist-otp-root-visual',
  setup(def, rootDisabled) {
    def.context.provide(BRUTALIST_INPUT_OTP_VISUAL, { disabled: false, invalid: false });
    const syncVisual = (run: RunHandle<BrutalistInputOtpRootProps>) => {
      const p = run.props.get();
      const field = run.context.tryRead(FIELD_CONTEXT);
      const disabled = Boolean(
        p.disabled || field?.disabled || rootDisabled.get()
      );
      const invalid = Boolean(p.invalid || field?.invalid);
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
