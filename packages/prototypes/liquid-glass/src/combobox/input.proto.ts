import { definePrototype, tw, type Prototype } from '@proto.ui/core/authoring';
import { COMMAND_BLOCKED, COMMAND_FOCUS, COMMAND_FOCUSED_ELEVATION } from '../interactive-surface';
import {
  asComboboxInput,
  type ComboboxInputProps,
  type ComboboxInputExposes,
} from '@proto.ui/prototypes-base/combobox';
import { bindBaseFact } from '../select/authoring-facts';

export type { ComboboxInputProps };

const editor = definePrototype({
  name: 'liquid-glass-combobox-input',
  setup(def) {
    const behavior = asComboboxInput();
    const motion = def.meta.preference('preference.reducedMotion');
    const disabled = def.state.define('disabled', {
      initialize: () => behavior.getState!('disabled')!.get(),
    });
    bindBaseFact(def, 'disabled', disabled, behavior.getState!('disabled')!);
    const focused = def.state.define('focused', {
      initialize: () => behavior.getState!('focused')!.get(),
    });
    bindBaseFact(def, 'focused', focused, behavior.getState!('focused')!);
    const focusVisible = def.state.define('focusVisible', {
      initialize: () => behavior.getState!('focusVisible')!.get(),
    });
    bindBaseFact(def, 'focusVisible', focusVisible, behavior.getState!('focusVisible')!);
    // Editing surface stays in the content layer; the open Content surface owns glass.
    def.rule({
      when: () => true,
      style: tw(
        'font-sans rounded-xl border border-border min-w-0 grow bg-background px-3 py-2 text-base text-foreground placeholder:text-muted-foreground outline-none transition-shadow'
      ),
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
      when: (read) => read.get(motion) === 'reduce',
      style: tw('duration-0'),
    });
    def.rule({
      when: (read) => read.get(disabled),
      style: tw(`${COMMAND_BLOCKED} bg-muted text-muted-foreground`),
    });
    return () => null;
  },
}) as Prototype<ComboboxInputProps, ComboboxInputExposes>;
editor.modules = asComboboxInput.modules;
export default editor;
