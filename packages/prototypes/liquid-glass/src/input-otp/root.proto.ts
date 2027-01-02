import {
  LIQUID_GLASS_INPUT_OTP_VISUAL,
  OTP_FIELD,
  type LiquidGlassInputOtpRootProps,
} from './visual';
import type { Prototype } from '@proto.ui/core/authoring';
import type { InputOtpRootExposes } from '@proto.ui/prototypes-base/input-otp';
import { definePrototype, tw } from '@proto.ui/core/authoring';
import { asInputOtpRoot } from '@proto.ui/prototypes-base/input-otp/root/proto';

// Content-layer OTP container: stays optically neutral so nested inputs/slots
// never stack glass-on-glass inside surrounding Liquid Glass sheets or cards.
const prototype = definePrototype({
  name: 'liquid-glass-input-otp-root',
  setup(def) {
    const state = asInputOtpRoot();
    const props = def.props.define({
      invalid: { type: 'boolean', default: false, empty: 'fallback' },
    });
    const field = def.context.consumeOptional(OTP_FIELD);
    def.context.provide(LIQUID_GLASS_INPUT_OTP_VISUAL, (r) => {
      const f = r.get(field);
      return {
        disabled: r.get(state.disabled) || (f.kind === 'some' && f.value.disabled),
        invalid: r.get(props.invalid) || (f.kind === 'some' && f.value.invalid),
      };
    });
    def.rule({
      when: () => true,
      style: tw('flex w-full min-w-0 flex-wrap items-center gap-3 font-sans text-foreground'),
    });
    return (r) => r.el('div', {}, [r.slot()]);
  },
});

export default prototype as Prototype<LiquidGlassInputOtpRootProps, InputOtpRootExposes>;
