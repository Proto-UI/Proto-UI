import { definePrototype, tw } from '@proto.ui/core/authoring';
import { asInputOtpRoot } from '@proto.ui/prototypes-base/input-otp/root/proto';
import { setupShadcnStyleScope04 } from '../style-scope/authoring';
import { INPUT_OTP_INVALID } from './visual';

export default definePrototype({
  name: 'shadcn-input-otp-root',
  setup(def) {
    const { disabled, invalid } = asInputOtpRoot();
    setupShadcnStyleScope04(def);
    const props = def.props.define({
      invalid: { type: 'boolean', default: false, empty: 'fallback' },
    });
    def.context.provide(INPUT_OTP_INVALID, (read) => read.get(props.invalid) || read.get(invalid));
    def.rule({
      when: () => true,
      style: tw('flex w-full min-w-0 flex-wrap items-center gap-0 text-foreground'),
    });
    def.rule({ when: (read) => read.get(disabled), style: tw('cursor-not-allowed opacity-50') });
    return (r) => r.el('div', {}, [r.slot()]);
  },
});
