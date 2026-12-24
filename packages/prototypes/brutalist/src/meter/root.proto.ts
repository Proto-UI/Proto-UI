import { definePrototype, tw } from '@proto.ui/core/authoring';
import { asMeterRoot } from '@proto.ui/prototypes-base/meter/root/proto';

const meterRoot = definePrototype({
  name: 'brutalist-meter-root',
  setup(def) {
    asMeterRoot();
    def.rule({
      when: () => true,
      style: tw('flex w-full min-w-0 flex-col gap-2 font-sans font-medium text-foreground'),
    });
    return (r) => r.el('div', {}, [r.slot()]);
  },
});

export default meterRoot;
