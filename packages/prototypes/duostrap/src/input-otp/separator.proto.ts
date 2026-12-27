import { definePrototype, tw } from '@proto.ui/core/authoring';
import { asInputOtpSeparator } from '@proto.ui/prototypes-base/input-otp/separator/proto';

const inputOtpSeparator = definePrototype({
  rootSurface: {
    resolution: { kind: 'host' },
    layout: {
      kind: 'explicit',
      targets: {
        react: 'inline-flex',
        vue3: 'inline-flex',
        vue2: 'inline-flex',
        'web-components': 'inline-flex',
        gpui: 'row',
        flutter: 'row',
      },
    },
  },
  name: 'duostrap-input-otp-separator',
  setup(def) {
    asInputOtpSeparator();
    def.rule({
      when: () => true,
      style: tw(
        'inline-flex shrink-0 items-center justify-center px-[5px] font-sans text-[14px] leading-[20px] text-muted-foreground select-none'
      ),
    });
    return (r) => r.slot();
  },
});

export default inputOtpSeparator;
