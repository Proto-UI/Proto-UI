import { definePrototype, tw } from '@proto.ui/core/authoring';
import { asProgressLabel } from '@proto.ui/prototypes-base/progress/label/proto';

const progressLabel = definePrototype({
  name: 'liquid-glass-progress-label',
  setup(def) {
    asProgressLabel();
    def.rule({
      when: () => true,
      style: tw('font-sans text-sm font-medium text-foreground'),
    });
    return (r) => r.el('div', {}, [r.slot()]);
  },
});

export default progressLabel;
