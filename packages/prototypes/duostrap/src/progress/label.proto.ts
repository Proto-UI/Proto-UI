import { definePrototype, tw } from '@proto.ui/core/authoring';
import { asProgressLabel } from '@proto.ui/prototypes-base/progress/label/proto';

const progressLabel = definePrototype({
  name: 'duostrap-progress-label',
  setup(def) {
    asProgressLabel();
    def.rule({
      when: () => true,
      style: tw('text-[14px] leading-[20px] font-normal'),
    });
    return (r) => r.el('div', {}, [r.slot()]);
  },
});

export default progressLabel;
