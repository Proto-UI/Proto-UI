import { definePrototype, tw } from '@proto.ui/core/authoring';
import { asTooltipTrigger } from '@proto.ui/prototypes-base/tooltip/trigger/proto';

const tooltipTrigger = definePrototype({
  name: 'duostrap-tooltip-trigger',
  setup(def) {
    const { disabled, focusVisible } = asTooltipTrigger();
    def.rule({
      when: () => true,
      style: tw('inline-flex items-center cursor-pointer outline-none'),
    });
    def.rule({
      when: (read) => read.get(focusVisible),
      style: tw('outline-2 outline-offset-2 outline-ring'),
    });
    def.rule({ when: (read) => read.get(disabled), style: tw('opacity-50 cursor-not-allowed') });
    return (r) => r.el('div', {}, [r.slot()]);
  },
});

export default tooltipTrigger;
