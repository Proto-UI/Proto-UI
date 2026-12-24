import { definePrototype, tw } from '@proto.ui/core/authoring';
import { asMeterLabel } from '@proto.ui/prototypes-base/meter/label/proto';

const meterLabel = definePrototype({
  name: 'liquid-glass-meter-label',
  setup(def) {
    asMeterLabel();
    def.rule({
      when: () => true,
      style: tw('font-sans text-sm font-medium text-foreground'),
    });
    return (r) => r.el('div', {}, [r.slot()]);
  },
});

export default meterLabel;
