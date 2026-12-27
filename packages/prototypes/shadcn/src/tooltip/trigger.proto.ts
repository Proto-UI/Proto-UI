import { definePrototype, tw } from '@proto.ui/core/authoring';
import { asTooltipTrigger } from '@proto.ui/prototypes-base/tooltip/trigger/proto';
import { setupShadcnStyleSelection04 } from '../style-scope/authoring';

const tooltipTrigger = definePrototype({
  name: 'shadcn-tooltip-trigger',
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
  setup(def) {
    const { disabled, hovered, focusVisible } = asTooltipTrigger();
    setupShadcnStyleSelection04(def, 'nova');
    const pressed = def.state.define<boolean>('tooltipTriggerPressed', {
      initialize: () => false,
    });
    const reducedMotion = def.meta.preference('preference.reducedMotion');

    const clearPressed = def.action('clearTooltipTriggerPress', (run) => {
      run.set(pressed, false);
    });
    def.event.on(
      'pointer.down',
      def.action('pressTooltipTrigger', (run) => {
        if (!run.get(disabled)) run.set(pressed, true);
      })
    );
    def.event.on('pointer.up', clearPressed);
    def.event.on('pointer.leave', clearPressed);
    def.event.on('pointer.cancel', clearPressed);
    def.event.on('press.cancel', clearPressed);
    def.lifecycle.onUnmounted(clearPressed);
    def.observe(
      disabled,
      def.action('clearDisabledTooltipTriggerPress', (run) => {
        if (run.get(disabled)) run.set(pressed, false);
      })
    );

    def.rule({ when: () => true, style: tw('inline-flex cursor-pointer outline-none') });
    def.rule({
      when: (read) => read.get(hovered),
      style: tw('opacity-70'),
    });
    def.rule({
      when: (read) => read.get(focusVisible),
      style: tw('ring-2 ring-ring ring-offset-2 ring-offset-background'),
    });
    def.rule({
      when: (read) => read.get(pressed) && !read.get(disabled),
      style: tw('scale-[0.98]'),
    });
    def.rule({
      when: (read) => read.get(disabled),
      style: tw('cursor-not-allowed opacity-50'),
    });
    def.rule({
      when: (read) => read.get(reducedMotion) === 'reduce',
      style: tw('transition-none'),
    });
    return (r) => r.slot();
  },
});

export default tooltipTrigger;
