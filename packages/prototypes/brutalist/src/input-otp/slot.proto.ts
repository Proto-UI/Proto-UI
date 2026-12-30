import { useBaseVisual } from '../field/base-projection';
import type { InputOtpSlotExposes } from '@proto.ui/prototypes-base/input-otp';
import { tw } from '@proto.ui/core';
import { definePrototype, type Prototype } from '@proto.ui/core/authoring';
import { asInputOtpSlot } from '@proto.ui/prototypes-base/input-otp';
import { OTP_SLOT_STYLE, useOtpSlotVisual, type BrutalistInputOtpSlotProps } from './visual';

const prototype = definePrototype({
  name: 'brutalist-input-otp-slot',
  setup(def) {
    const { active, character } = asInputOtpSlot().stateHandles!;
    def.props.define({ invalid: { type: 'boolean', default: false, empty: 'fallback' } });
    const { brutalistOtpSlotInvalid: invalid, brutalistOtpSlotDisabled: disabled } =
      useOtpSlotVisual().stateHandles!;
    def.rule({ when: () => true, style: OTP_SLOT_STYLE });
    useBaseVisual((base) => {
      base.rule({
        when: (w) => w.all(w.state(active).eq(true), w.state(invalid).eq(false)),
        intent: (i) =>
          i.feedback.style.use(
            tw(
              'z-10 bg-main text-main-foreground ring-2 ring-ring ring-offset-2 ring-offset-background'
            )
          ),
      });
      base.rule({
        when: (w) => w.all(w.state(invalid).eq(true), w.state(active).eq(false)),
        intent: (i) => i.feedback.style.use(tw('border-destructive text-destructive-ink')),
      });
      base.rule({
        when: (w) => w.all(w.state(invalid).eq(true), w.state(active).eq(true)),
        intent: (i) =>
          i.feedback.style.use(
            tw(
              'z-10 border-destructive bg-destructive text-destructive-foreground ring-2 ring-destructive ring-offset-2 ring-offset-background'
            )
          ),
      });
      base.rule({
        when: (w) => w.state(disabled).eq(true),
        intent: (i) => i.feedback.style.use(tw('opacity-50 cursor-not-allowed shadow-none')),
      });
    });
    return (r) => r.el('div', {}, [character.get()]);
  },
});

export default prototype as Prototype<BrutalistInputOtpSlotProps, InputOtpSlotExposes>;
