import { definePrototype, tw } from '@proto.ui/core/authoring';
import { asTooltipTrigger } from '@proto.ui/prototypes-base/tooltip/trigger/proto';
import { COMMAND_BLOCKED, COMMAND_FOCUS } from '../interactive-surface';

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
  name: 'liquid-glass-tooltip-trigger',
  setup(def) {
    const { disabled, focusVisible } = asTooltipTrigger();
    def.rule({ when: () => true, style: tw('inline-flex items-center rounded-full outline-none') });
    def.rule({ when: (read) => read.get(focusVisible), style: tw(COMMAND_FOCUS) });
    def.rule({ when: (read) => read.get(disabled), style: tw(COMMAND_BLOCKED) });
    return (r) => r.slot();
  },
});

export default tooltipTrigger;
