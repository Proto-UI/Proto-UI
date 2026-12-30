import { tw } from '@proto.ui/core';
import { definePrototype, type Prototype } from '@proto.ui/core/authoring';
import { asInputOtpRoot, type InputOtpRootExposes } from '@proto.ui/prototypes-base/input-otp';
import { useBaseVisual } from '../field/base-projection';
import { BRUTALIST_DISABLED_TOKENS } from '../style';
import { OTP_ROOT_STYLE, useOtpRootVisual, type BrutalistInputOtpRootProps } from './visual';

const prototype = definePrototype({
  name: 'brutalist-input-otp-root',
  setup(def) {
    const { disabled } = asInputOtpRoot().stateHandles!;
    def.props.define({ invalid: { type: 'boolean', default: false, empty: 'fallback' } });
    def.rule({ when: () => true, style: OTP_ROOT_STYLE });
    useBaseVisual((base) => {
      base.rule({
        when: (w) => w.state(disabled).eq(true),
        intent: (i) => i.feedback.style.use(tw(`${BRUTALIST_DISABLED_TOKENS} cursor-not-allowed`)),
      });
    });
    useOtpRootVisual(disabled);
    return (r) => r.el('div', {}, [r.slot()]);
  },
});

export default prototype as Prototype<BrutalistInputOtpRootProps, InputOtpRootExposes>;
