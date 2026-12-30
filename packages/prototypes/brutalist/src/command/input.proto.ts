import { definePrototype, tw, type Prototype } from '@proto.ui/core/authoring';
import {
  asCommandInput,
  type CommandInputProps,
  type CommandInputExposes,
} from '@proto.ui/prototypes-base/command';
import { baseFact, setupBrutalistFlatMotion04 } from '../select/authoring-facts';

const editor = definePrototype({
  name: 'brutalist-command-input',
  setup(def) {
    const behavior = asCommandInput();
    const disabled = baseFact(def, 'disabled', behavior.getState!('disabled')!);
    const focusVisible = baseFact(def, 'focusVisible', behavior.getState!('focusVisible')!);
    def.rule({
      when: () => true,
      style: tw(
        'rounded-none border-0 border-b-2 border-border min-w-0 w-full grow bg-secondary-background px-3 py-2.5 font-sans text-sm font-medium text-foreground placeholder:text-muted-foreground outline-none'
      ),
    });
    setupBrutalistFlatMotion04(def);
    def.rule({
      when: (read) => read.get(focusVisible),
      style: tw('bg-background ring-2 ring-ring ring-inset'),
    });
    def.rule({
      when: (read) => read.get(disabled),
      style: tw('opacity-50 cursor-not-allowed'),
    });
    return () => null;
  },
}) as Prototype<CommandInputProps, CommandInputExposes>;
editor.modules = asCommandInput.modules;
export default editor;
