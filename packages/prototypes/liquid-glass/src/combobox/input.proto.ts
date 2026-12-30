import { definePrototype, tw, type Prototype } from '@proto.ui/core/authoring';
import { COMMAND_BLOCKED, COMMAND_FOCUS, COMMAND_FOCUSED_ELEVATION } from '../interactive-surface';
import {
  asComboboxInput,
  type ComboboxInputProps,
  type ComboboxInputExposes,
} from '@proto.ui/prototypes-base/combobox';
import { useBaseVisual } from '../select/authoring-facts';

export type { ComboboxInputProps };

const editor = definePrototype({
  name: 'liquid-glass-combobox-input',
  setup(def) {
    const behavior = asComboboxInput();
    const disabled = behavior.getState!('disabled')!;
    // Editing surface stays in the content layer; the open Content surface owns glass.
    def.rule({
      when: () => true,
      style: tw(
        'font-sans rounded-xl border border-border min-w-0 grow bg-background px-3 py-2 text-base text-foreground placeholder:text-muted-foreground outline-none transition-shadow'
      ),
    });
    useBaseVisual((base) => {
      base.rule({
        when: (w) =>
          w.all(w.state(behavior.getState!('focused')!).eq(true), w.state(disabled).eq(false)),
        intent: (i) => i.feedback.style.use(tw(COMMAND_FOCUSED_ELEVATION)),
      });
      base.rule({
        when: (w) => w.state(behavior.getState!('focusVisible')!).eq(true),
        intent: (i) => i.feedback.style.use(tw(COMMAND_FOCUS)),
      });
      base.rule({
        when: (w) => w.meta('preference.reducedMotion').eq('reduce'),
        intent: (i) => i.feedback.style.use(tw('duration-0')),
      });
      base.rule({
        when: (w) => w.state(disabled).eq(true),
        intent: (i) => i.feedback.style.use(tw(`${COMMAND_BLOCKED} bg-muted text-muted-foreground`)),
      });
    });
    return () => null;
  },
}) as Prototype<ComboboxInputProps, ComboboxInputExposes>;
editor.modules = asComboboxInput.modules;
export default editor;
