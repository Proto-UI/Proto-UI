import { definePrototype, tw, type Prototype } from '@proto.ui/core/authoring';
import { BRUTALIST_DISABLED_TOKENS, BRUTALIST_FOCUS_TOKENS } from '../style';
import {
  asComboboxInput,
  type ComboboxInputProps,
  type ComboboxInputExposes,
} from '@proto.ui/prototypes-base/combobox';
import { useBaseVisual } from '../select/authoring-facts';

const editor = definePrototype({
  name: 'brutalist-combobox-input',
  setup(def) {
    const behavior = asComboboxInput();
    const focusVisible = behavior.getState!('focusVisible')!;
    const disabled = behavior.getState!('disabled')!;
    def.rule({
      when: () => true,
      style: tw(
        'rounded-base border-2 border-black font-sans font-medium min-w-0 h-10 grow bg-secondary-background px-3 py-2 text-sm text-foreground placeholder:text-muted-foreground outline-none'
      ),
    });
    useBaseVisual((base) => {
      base.rule({
        when: (w) => w.state(focusVisible).eq(true),
        intent: (i) => i.feedback.style.use(tw(BRUTALIST_FOCUS_TOKENS)),
      });
      base.rule({
        when: (w) => w.state(disabled).eq(true),
        intent: (i) => i.feedback.style.use(tw(`${BRUTALIST_DISABLED_TOKENS} cursor-not-allowed`)),
      });
    });
    return () => null;
  },
}) as Prototype<ComboboxInputProps, ComboboxInputExposes>;
editor.modules = asComboboxInput.modules;
export default editor;
