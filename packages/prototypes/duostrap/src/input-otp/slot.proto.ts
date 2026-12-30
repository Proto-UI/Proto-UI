import type { InputOtpSlotExposes } from '@proto.ui/prototypes-base/input-otp';
import { definePrototype, tw } from '@proto.ui/core/authoring';
import { asInputOtpSlot } from '@proto.ui/prototypes-base/input-otp';
import { projectBase, useBaseVisual, type BaseStyleHandle } from '../field/base-projection';
import { duostrapLightControlInvalidPaint } from '../input/visual';
import { useDuostrapOtpSlotVisual, type DuostrapInputOtpSlotProps } from './visual';

const prototype = definePrototype({
  name: 'duostrap-input-otp-slot',
  setup(def) {
    const inherited = asInputOtpSlot();
    const active = inherited.stateHandles!.active;
    const character = inherited.stateHandles!.character;
    def.props.define({
      invalid: { type: 'boolean', default: false, empty: 'fallback' },
    });
    const {
      duostrapOtpSlotInvalid: invalid,
      duostrapOtpSlotDisabled: disabled,
    } = useDuostrapOtpSlotVisual().stateHandles!;
    const reducedMotion = def.meta.preference('preference.reducedMotion');
    def.rule({
      when: () => true,
      style: tw(
        'inline-flex w-[30px] h-[30px] shrink-0 items-center justify-center rounded-[4px] border border-[#ccc] bg-white font-sans text-[14px] leading-[20px] font-normal tabular-nums text-[#555] shadow-[inset_0_1px_1px_rgb(0_0_0/7.5%)] transition-[border,box-shadow] duration-200 ease-linear'
      ),
    });
    useBaseVisual((base) => {
      base.rule({
        when: (w) => w.all(w.state(active).eq(true), w.state(invalid).eq(false)),
        intent: (i) =>
          i.feedback.style.use(
            tw(
              'border-[rgb(82_168_236/80%)] shadow-[inset_0_1px_1px_rgb(0_0_0/7.5%),0_0_8px_rgb(82_168_236/60%)]'
            ) as unknown as BaseStyleHandle
          ),
      });
      base.rule({
        when: (w) => w.all(w.state(invalid).eq(true), w.state(active).eq(false)),
        intent: (i) =>
          i.feedback.style.use(tw(duostrapLightControlInvalidPaint) as unknown as BaseStyleHandle),
      });
      base.rule({
        when: (w) => w.all(w.state(invalid).eq(true), w.state(active).eq(true)),
        intent: (i) =>
          i.feedback.style.use(
            tw(
              `${duostrapLightControlInvalidPaint} shadow-[inset_0_1px_1px_rgb(0_0_0/7.5%),0_0_6px_#d59392]`
            ) as unknown as BaseStyleHandle
          ),
      });
      base.rule({
        when: (w) => w.state(disabled).eq(true),
        intent: (i) =>
          i.feedback.style.use(tw('bg-[#eee] cursor-not-allowed') as unknown as BaseStyleHandle),
      });
    });
    def.rule({
      when: (read) => read.get(reducedMotion) === 'reduce',
      style: tw('transition-none'),
    });
    return (r) => r.el('div', {}, [character.get()]);
  },
});

export default projectBase<DuostrapInputOtpSlotProps, InputOtpSlotExposes>(
  prototype,
  asInputOtpSlot.modules
);
