import { definePrototype, tw } from '@proto.ui/core/authoring';
import { asMeterRoot } from '@proto.ui/prototypes-base/meter/root/proto';
import { setupShadcnStyleScope04 } from '../style-scope/authoring';

const meterRoot = definePrototype({
  name: 'shadcn-meter-root',
  setup(def) {
    asMeterRoot();
    setupShadcnStyleScope04(def);
    def.rule({
      when: () => true,
      style: tw('flex w-full min-w-0 flex-col gap-2 text-foreground'),
    });
    return (r) => r.el('div', {}, [r.slot()]);
  },
});

export default meterRoot;
