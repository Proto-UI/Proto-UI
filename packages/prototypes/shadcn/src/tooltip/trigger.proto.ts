import { definePrototype, tw } from '@proto.ui/core';
import { asTooltipTrigger } from '@proto.ui/prototypes-base/tooltip';
import type { ShadcnTooltipTriggerExposes, ShadcnTooltipTriggerProps } from './types';
import { setupOverlayStyle } from '../dialog/style';

const tooltipTrigger = definePrototype<ShadcnTooltipTriggerProps, ShadcnTooltipTriggerExposes>({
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
  name: 'shadcn-tooltip-trigger',
  setup(def) {
    const state = asTooltipTrigger().stateHandles;
    if (!state) {
      throw new Error(
        '[shadcn-tooltip-trigger] asTooltipTrigger must project Tooltip Trigger state handles.'
      );
    }
    const { disabled, hovered, focusVisible } = state;
    const pressed = def.state.fromInteraction('pressed');
    setupOverlayStyle(def, 'nova');

    def.feedback.style.use(tw('inline-flex cursor-pointer outline-none'));
    def.rule({
      when: (when) => when.state(hovered).eq(true),
      intent: (intent) => intent.feedback.style.use(tw('opacity-70')),
    });
    def.rule({
      when: (when) => when.state(focusVisible).eq(true),
      intent: (intent) =>
        intent.feedback.style.use(tw('ring-2 ring-ring ring-offset-2 ring-offset-background')),
    });
    def.rule({
      when: (when) => when.all(when.state(pressed).eq(true), when.state(disabled).eq(false)),
      intent: (intent) => intent.feedback.style.use(tw('scale-[0.98]')),
    });
    def.rule({
      when: (when) => when.state(disabled).eq(true),
      intent: (intent) => intent.feedback.style.use(tw('cursor-not-allowed opacity-50')),
    });
    def.rule({
      when: (when) => when.meta('preference.reducedMotion').eq('reduce'),
      intent: (intent) => intent.feedback.style.use(tw('transition-none')),
    });
  },
});

export default tooltipTrigger;
