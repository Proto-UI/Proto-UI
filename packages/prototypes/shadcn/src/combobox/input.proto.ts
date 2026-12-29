import { definePrototype, tw, type Prototype } from '@proto.ui/core/authoring';
import { baseFact } from "./base-facts";
import { asComboboxInput } from '@proto.ui/prototypes-base/combobox';
import type { ComboboxInputProps, ComboboxInputExposes } from './types';
import { setupSearchInputPaint } from './visual';
const editor = definePrototype({
  name: 'shadcn-combobox-input',
  setup(def) {
    const behavior = asComboboxInput();
    const props = def.props.define({
      invalid: { default: false, type: 'boolean', empty: 'fallback' },
    });
    const disabled = baseFact(def, "disabled", behavior.getState!("disabled")!);
    setupSearchInputPaint(def, {
      disabled,
      focusVisible: baseFact(def, "focusVisible", behavior.getState!("focusVisible")!),
      invalid: props.invalid,
    });
    def.rule({
      when: (read) => read.get(props.invalid) === true && !read.get(disabled),
      style: tw('border-destructive ring-2 ring-destructive/30'),
    });
    return () => null;
  },
}) as Prototype<ComboboxInputProps, ComboboxInputExposes>;
editor.modules = asComboboxInput.modules;
export default editor;
