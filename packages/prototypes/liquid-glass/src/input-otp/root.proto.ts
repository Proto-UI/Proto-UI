import type { InputOtpRootExposes } from '@proto.ui/prototypes-base/input-otp';
import { definePrototype, tw } from '@proto.ui/core/authoring';
import { FIELD_CONTEXT } from '@proto.ui/prototypes-base/field';
import { asInputOtpRoot } from '@proto.ui/prototypes-base/input-otp';
import { projectBase, useBaseVisual } from '../field/base-projection';
import { LIQUID_GLASS_INPUT_OTP_VISUAL, type LiquidGlassInputOtpRootProps } from './visual';

// Content-layer OTP container: stays optically neutral so nested inputs/slots
// never stack glass-on-glass inside surrounding Liquid Glass sheets or cards.
const prototype = definePrototype({
  name: 'liquid-glass-input-otp-root',
  setup(def) {
    const inherited = asInputOtpRoot();
    def.props.define({ invalid: { type: 'boolean', default: false, empty: 'fallback' } });
    def.rule({
      when: () => true,
      style: tw('flex w-full min-w-0 flex-wrap items-center gap-3 font-sans text-foreground'),
    });
    // Base OTP and Field still publish Core Context; the visual merge keeps its subscriptions.
    useBaseVisual((base) => {
      base.context.provide(LIQUID_GLASS_INPUT_OTP_VISUAL, { disabled: false, invalid: false });
      const syncVisual: Parameters<typeof base.lifecycle.onCreated>[0] = (run) => {
        const p = run.props.get();
        const field = run.context.tryRead(FIELD_CONTEXT);
        const disabled = Boolean(
          p.disabled || field?.disabled || inherited.stateHandles!.disabled.get()
        );
        const invalid = Boolean(p.invalid || field?.invalid);
        const prev = run.context.read(LIQUID_GLASS_INPUT_OTP_VISUAL);
        if (prev.disabled !== disabled || prev.invalid !== invalid) {
          run.context.update(LIQUID_GLASS_INPUT_OTP_VISUAL, { disabled, invalid });
        }
      };
      base.context.subscribe(LIQUID_GLASS_INPUT_OTP_VISUAL);
      base.context.trySubscribe(FIELD_CONTEXT, syncVisual);
      base.lifecycle.onCreated(syncVisual);
      base.lifecycle.onMounted(syncVisual);
      base.props.watch(['disabled', 'invalid'], syncVisual);
    });
    return (r) => r.slot();
  },
});

export default projectBase<LiquidGlassInputOtpRootProps, InputOtpRootExposes>(
  prototype,
  asInputOtpRoot.modules
);
