import { definePrototype, tw } from '@proto.ui/core/authoring';
import { asTooltipTrigger } from '@proto.ui/prototypes-base/tooltip/trigger/proto';

const tooltipTrigger = definePrototype({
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
    return (r) => r.slot();
  },
});

export default tooltipTrigger;
