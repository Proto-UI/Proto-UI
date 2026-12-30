import { definePrototype, tw, type Prototype } from '@proto.ui/core/authoring';
import {
  asCommandInput,
  type CommandInputProps,
  type CommandInputExposes,
} from '@proto.ui/prototypes-base/command';
import { setupBrutalistFlatMotion04, useBaseVisual } from '../select/authoring-facts';

const editor = definePrototype({
  name: 'brutalist-command-input',
  setup(def) {
    const behavior = asCommandInput();
    const focusVisible = behavior.getState!('focusVisible')!;
    const disabled = behavior.getState!('disabled')!;
    def.rule({
      when: () => true,
      style: tw(
        'rounded-none border-0 border-b-2 border-border min-w-0 w-full grow bg-secondary-background px-3 py-2.5 font-sans text-sm font-medium text-foreground placeholder:text-muted-foreground outline-none'
      ),
    });
    setupBrutalistFlatMotion04(def);
    useBaseVisual((base) => {
      base.rule({
        when: (w) => w.state(focusVisible).eq(true),
        intent: (i) => i.feedback.style.use(tw('bg-background ring-2 ring-ring ring-inset')),
      });
      base.rule({
        when: (w) => w.state(disabled).eq(true),
        intent: (i) => i.feedback.style.use(tw('opacity-50 cursor-not-allowed')),
      });
    });
    return () => null;
  },
}) as Prototype<CommandInputProps, CommandInputExposes>;
editor.modules = asCommandInput.modules;
export default editor;
