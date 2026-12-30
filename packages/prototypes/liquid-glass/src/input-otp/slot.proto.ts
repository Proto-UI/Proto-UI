import type { InputOtpSlotExposes } from '@proto.ui/prototypes-base/input-otp';
import { definePrototype } from '@proto.ui/core/authoring';
import { FIELD_CONTEXT } from '@proto.ui/prototypes-base/field';
import { asInputOtpSlot, INPUT_OTP_CONTEXT } from '@proto.ui/prototypes-base/input-otp';
import { setupFieldPaint } from '../field-paint';
import { projectBase, useBaseVisual } from '../field/base-projection';
import { LIQUID_GLASS_INPUT_OTP_VISUAL, type LiquidGlassInputOtpSlotProps } from './visual';

const prototype = definePrototype({
  name: 'liquid-glass-input-otp-slot',
  setup(def) {
    const inherited = asInputOtpSlot();
    def.props.define({ invalid: { type: 'boolean', default: false, empty: 'fallback' } });
    const { active, character } = inherited.stateHandles!;
    useBaseVisual((base) => {
      const invalid = base.state.bool('liquidGlassOtpSlotInvalid', false);
      const disabled = base.state.bool('liquidGlassOtpSlotDisabled', false);
      const syncVisual: Parameters<typeof base.lifecycle.onCreated>[0] = (run) => {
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
      base.context.trySubscribe(LIQUID_GLASS_INPUT_OTP_VISUAL, syncVisual);
      base.context.subscribe(INPUT_OTP_CONTEXT, syncVisual);
      base.context.trySubscribe(FIELD_CONTEXT, syncVisual);
      base.props.watch(['invalid'], syncVisual);
      base.lifecycle.onCreated(syncVisual);
      base.lifecycle.onMounted(syncVisual);
      base.lifecycle.onUpdated(syncVisual);
      setupFieldPaint(
        base,
        { focus: active, disabled, invalid },
        'relative inline-flex min-w-0 items-center justify-center font-sans tabular-nums',
        'h-12 w-10 px-0 rounded-[12px]'
      );
    });
    // Base renders the character it holds; the plain root only carries it.
    return (r) => r.el('div', {}, [character.get()]);
  },
});

export default projectBase<LiquidGlassInputOtpSlotProps, InputOtpSlotExposes>(
  prototype,
  asInputOtpSlot.modules
);
