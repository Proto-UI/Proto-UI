import { definePrototype, tw, type Prototype } from '@proto.ui/core/authoring';
import { baseFact } from '../combobox/base-facts';
import { asAutocompleteInput } from '@proto.ui/prototypes-base/autocomplete';
import type { AutocompleteInputProps, AutocompleteInputExposes } from './types';
import { setupSearchInputPaint } from '../combobox/visual';

const editor = definePrototype({
  name: 'shadcn-autocomplete-input',
  setup(def) {
    const motion = def.meta.preference('preference.reducedMotion');
    const behavior = asAutocompleteInput();
    const disabled = baseFact(def, 'disabled', behavior.getState!('disabled')!);
    const focusVisible = baseFact(def, 'focusVisible', behavior.getState!('focusVisible')!);
    const props = def.props.define({
      size: {
        default: 'default',
        type: 'enum',
        empty: 'fallback',
        options: ['sm', 'default', 'lg'],
      },
      invalid: { default: false, type: 'boolean', empty: 'fallback' },
    });
    setupSearchInputPaint(def, {
      disabled,
      focusVisible,
      invalid: props.invalid,
    });
    def.rule({ when: () => true, style: tw('flex-1') });
    def.rule({
      when: (read) => read.get(props.size) === 'sm',
      style: tw('h-7 px-2 text-xs'),
    });
    def.rule({
      when: (read) => read.get(props.size) === 'lg',
      style: tw('h-10 px-3.5 text-sm'),
    });
    def.rule({
      when: (read) => read.get(props.invalid) === true && !read.get(focusVisible),
      style: tw('border-destructive ring-destructive/20'),
    });
    def.rule({
      when: (read) => read.get(props.invalid) === true && read.get(focusVisible),
      style: tw('border-destructive ring-3 ring-destructive/30'),
    });
    def.rule({
      when: (read) => read.get(motion) !== 'no-preference',
      style: tw('transition-none'),
    });
    return () => null;
  },
}) as Prototype<AutocompleteInputProps, AutocompleteInputExposes>;
editor.modules = asAutocompleteInput.modules;
export default editor;
