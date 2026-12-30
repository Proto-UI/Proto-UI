import type { Prototype } from '@proto.ui/core';
import { definePrototype, tw } from '@proto.ui/core/authoring';
import {
  asAutocompleteInput,
  type AutocompleteInputProps,
  type AutocompleteInputExposes,
} from '@proto.ui/prototypes-base/autocomplete';
import { useVisualRules } from '../select/visual-authoring';

const editor = definePrototype({
  name: 'duostrap-autocomplete-input',
  setup(def) {
    const behavior = asAutocompleteInput();
    def.rule({
      when: () => true,
      style: tw(
        'inline-block box-border h-[30px] w-[220px] min-w-0 rounded-[4px] border border-border px-[6px] py-[4px] text-[14px] font-normal leading-[20px] shadow-[inset_0_1px_1px_rgb(0_0_0/7.5%)]'
      ),
    });
    // forms.less uses a 206px content box plus 12px padding and 2px border.
    useVisualRules([
      {
        when: (w) => w.state(behavior.getState!('disabled')!).eq(false),
        style: tw('bg-background text-foreground'),
      },
      {
        when: (w) =>
          w.all(
            w.state(behavior.getState!('focused')!).eq(true),
            w.state(behavior.getState!('disabled')!).eq(false)
          ),
        style: tw(
          'outline-none border-[rgb(82_168_236/80%)] shadow-[inset_0_1px_1px_rgb(0_0_0/7.5%),0_0_8px_rgb(82_168_236/60%)]'
        ),
      },
      {
        when: (w) => w.state(behavior.getState!('focusVisible')!).eq(true),
        style: tw('ring-1 ring-ring'),
      },
      {
        when: (w) => w.state(behavior.getState!('disabled')!).eq(true),
        style: tw('bg-[#eee] text-[#555] cursor-not-allowed'),
      },
    ]);
    // The Base hook hosts the native text control; the adapter draws it as the part's root.
    return () => null;
  },
});
editor.modules = asAutocompleteInput.modules;
export default editor as Prototype<AutocompleteInputProps, AutocompleteInputExposes>;
