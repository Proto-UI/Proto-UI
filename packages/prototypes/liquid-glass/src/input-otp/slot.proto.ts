import { FIELD_DISABLED, ROW_FIELD } from '../content-surface';
import { setupFieldPaint04 } from '../field/paint04';
import {
  LIQUID_GLASS_INPUT_OTP_VISUAL,
  OTP_FIELD,
  type LiquidGlassInputOtpSlotProps,
} from './visual';
import type { Prototype } from '@proto.ui/core/authoring';
import type { InputOtpSlotExposes } from '@proto.ui/prototypes-base/input-otp';
import { definePrototype } from '@proto.ui/core/authoring';
import { asInputOtpSlot } from '@proto.ui/prototypes-base/input-otp/slot/proto';

const prototype = definePrototype({
  name: 'liquid-glass-input-otp-slot',
  setup(def) {
    const state = asInputOtpSlot();
    const props = def.props.define({
      invalid: { type: 'boolean', default: false, empty: 'fallback' },
    });
    const visual = def.context.consumeOptional(LIQUID_GLASS_INPUT_OTP_VISUAL);
    const field = def.context.consumeOptional(OTP_FIELD);
    const invalid = def.derive('liquidGlassOtpSlotInvalid', (r) => {
      const v = r.get(visual);
      const f = r.get(field);
      return (
        r.get(props.invalid) ||
        (v.kind === 'some' && v.value.invalid) ||
        (f.kind === 'some' && f.value.invalid)
      );
    });
    const disabled = def.derive('liquidGlassOtpSlotDisabled', (r) => {
      const v = r.get(visual);
      return r.get(state.disabled) || (v.kind === 'some' && v.value.disabled);
    });
    setupFieldPaint04(
      def,
      state.active,
      disabled,
      invalid,
      'relative inline-flex min-w-0 items-center justify-center font-sans tabular-nums',
      'h-12 w-10 px-0 rounded-[12px]',
      ROW_FIELD,
      FIELD_DISABLED,
      false
    );
    return (r) => r.el('div', {}, [r.get(state.character)]);
  },
});

export default prototype as Prototype<LiquidGlassInputOtpSlotProps, InputOtpSlotExposes>;
