import { definePrototype, tw } from '@proto.ui/core/authoring';
import { asMeterRoot } from '@proto.ui/prototypes-base/meter/root/proto';

const meterRoot = definePrototype({
  rootSurface: {
    resolution: { kind: 'host' },
    layout: {
      kind: 'explicit',
      targets: {
        react: 'flex',
        vue3: 'flex',
        vue2: 'flex',
        'web-components': 'flex',
        gpui: 'row',
        flutter: 'row',
      },
    },
  },
  name: 'duostrap-meter-root',
  setup(def) {
    asMeterRoot();
    // Meter is a Proto extension. It borrows the historical progress grammar,
    // not Progress's semantic role or an unshipped Bootstrap Meter protocol.
    def.rule({
      when: () => true,
      style: tw(
        'flex w-full min-w-0 flex-col gap-[5px] mb-[20px] font-sans text-[14px] leading-[20px] text-foreground'
      ),
    });
    return (r) => r.slot();
  },
});

export default meterRoot;
