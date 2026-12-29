import { definePrototype, tw, type Prototype } from '@proto.ui/core/authoring';
import { baseFact } from "../combobox/base-facts";
import {
  asAutocompleteTextarea,
  type AutocompleteTextareaExposes,
  type AutocompleteTextareaProps as BaseAutocompleteTextareaProps,
} from '@proto.ui/prototypes-base/autocomplete';
import { type ShadcnStyleProps } from '../style-scope';
import { setupSearchInputPaint } from '../combobox/visual';

export type AutocompleteTextareaProps = BaseAutocompleteTextareaProps &
  ShadcnStyleProps & { invalid?: boolean };
export type { AutocompleteTextareaExposes };

const editor = definePrototype({
  name: 'shadcn-autocomplete-textarea',
  setup(def) {
    const motion = def.meta.preference("preference.reducedMotion");
    const behavior = asAutocompleteTextarea();
    const disabled = baseFact(def, "disabled", behavior.getState!("disabled")!);
    const focusVisible = baseFact(def, "focusVisible", behavior.getState!("focusVisible")!);
    const props = def.props.define({ invalid: { default: false, type: 'boolean', empty: 'fallback' } });
    setupSearchInputPaint(def, { disabled, focusVisible, invalid: props.invalid });
    def.rule({
      when: () => true,
      style: tw('h-auto min-h-16 py-2 flex-1 resize-y'),
    });
    def.rule({
      when: (read) => read.get(props.invalid) === true,
      style: tw('border-destructive ring-destructive/20'),
    });
    def.rule({
      when: (read) => read.get(props.invalid) === true && read.get(focusVisible),
      style: tw('border-destructive ring-3 ring-destructive/30'),
    });
    def.rule({
      when: (read) => read.get(motion) !== "no-preference",
      style: tw('transition-none'),
    });
    return () => null;
  },
}) as Prototype<AutocompleteTextareaProps, AutocompleteTextareaExposes>;
editor.modules = asAutocompleteTextarea.modules;
export default editor;
