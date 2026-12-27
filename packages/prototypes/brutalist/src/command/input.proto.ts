import { definePrototype, tw } from '@proto.ui/core';
import {
  asCommandInput,
  type CommandInputProps,
  type CommandInputExposes,
} from '@proto.ui/prototypes-base/command';
import { setupBrutalistFlatMotion } from '../motion';
export default definePrototype<CommandInputProps, CommandInputExposes>({
  rootSurface: {
    resolution: { kind: 'declared', tag: 'input' },
    layout: {
      kind: 'explicit',
      targets: {
        react: 'inline-block',
        vue3: 'inline-block',
        vue2: 'inline-block',
        'web-components': 'inline-block',
        gpui: 'box',
        flutter: 'box',
      },
    },
  },
  name: 'brutalist-command-input',
  modules: asCommandInput.modules,
  setup(def) {
    const behavior = asCommandInput();
    def.feedback.style.use(
      tw(
        'rounded-none border-0 border-b-2 border-border min-w-0 w-full grow bg-secondary-background px-3 py-2.5 font-sans text-sm font-medium text-foreground placeholder:text-muted-foreground outline-none'
      )
    );
    setupBrutalistFlatMotion(def);
    def.rule({
      when: (w) => w.state(behavior.getState!('focusVisible')!).eq(true),
      intent: (i) => i.feedback.style.use(tw('bg-background ring-2 ring-ring ring-inset')),
    });
    def.rule({
      when: (w) => w.state(behavior.getState!('disabled')!).eq(true),
      intent: (i) => i.feedback.style.use(tw('opacity-50 cursor-not-allowed')),
    });
    return () => null;
  },
});
