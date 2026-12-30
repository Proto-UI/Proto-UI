import { definePrototype, tw, type Prototype } from '@proto.ui/core/authoring';
import {
  asCommandInput,
  type CommandInputProps,
  type CommandInputExposes,
} from '@proto.ui/prototypes-base/command';
import { COMMAND_BLOCKED, COMMAND_FOCUS, COMMAND_FOCUSED_ELEVATION } from '../interactive-surface';
import { baseFact } from '../select/authoring-facts';

const editor = definePrototype({
  name: 'liquid-glass-command-input',
  setup(def) {
    const behavior = asCommandInput();
    const motion = def.meta.preference('preference.reducedMotion');
    const focused = baseFact(def, 'focused', behavior.getState!('focused')!);
    const disabled = baseFact(def, 'disabled', behavior.getState!('disabled')!);
    const focusVisible = baseFact(def, 'focusVisible', behavior.getState!('focusVisible')!);
    def.rule({
      when: () => true,
      style: tw(
        'w-full min-w-0 grow rounded-xl border border-border bg-secondary px-3 py-2 font-sans text-sm text-foreground placeholder:text-muted-foreground outline-none'
      ),
    });
    def.rule({
      when: (read) => read.get(motion) === 'no-preference',
      style: tw('transition-colors duration-150'),
    });
    def.rule({
      when: (read) => read.get(focused) && !read.get(disabled),
      style: tw(COMMAND_FOCUSED_ELEVATION),
    });
    def.rule({
      when: (read) => read.get(focusVisible),
      style: tw(COMMAND_FOCUS),
    });
    def.rule({
      when: (read) => read.get(disabled),
      style: tw(`${COMMAND_BLOCKED} bg-muted text-muted-foreground`),
    });
    return () => null;
  },
}) as Prototype<CommandInputProps, CommandInputExposes>;
editor.modules = asCommandInput.modules;
export default editor;
