import { definePrototype, tw } from '@proto.ui/core';
import { asTooltipGroup } from '@proto.ui/prototypes-base/tooltip';
import type { ShadcnTooltipGroupExposes, ShadcnTooltipGroupProps } from './types';
import { setupShadcnStyleScope } from '../style-scope';

const tooltipGroup = definePrototype<ShadcnTooltipGroupProps, ShadcnTooltipGroupExposes>({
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
  name: 'shadcn-tooltip-group',
  setup(def) {
    asTooltipGroup();
    setupShadcnStyleScope(def);
    def.feedback.style.use(tw('inline-flex'));
  },
});

export default tooltipGroup;
