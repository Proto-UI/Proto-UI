import { definePrototype, tw } from '@proto.ui/core/authoring';
import { asInputOtpSeparator } from '@proto.ui/prototypes-base/input-otp/separator/proto';
import { setupShadcnStyleSelection04 } from '../style-scope/authoring';

const inputOtpSeparator = definePrototype({
  name: 'shadcn-input-otp-separator',
  setup(def) {
    asInputOtpSeparator();
    setupShadcnStyleSelection04(def, 'nova');
    // Retain the Base slot while giving dividers balanced spacing and muted tone.
    def.rule({
      when: () => true,
      style: tw(
        'inline-flex shrink-0 items-center justify-center px-2 text-muted-foreground select-none'
      ),
    });
    return (r) => r.el('div', {}, [r.slot()]);
  },
});

export default inputOtpSeparator;
