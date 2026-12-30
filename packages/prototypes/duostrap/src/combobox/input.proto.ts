import type { Prototype } from '@proto.ui/core';
import { definePrototype, tw } from '@proto.ui/core/authoring';
import {
  asComboboxInput,
  type ComboboxInputProps,
  type ComboboxInputExposes,
} from '@proto.ui/prototypes-base/combobox';
import { useVisualRules } from '../select/visual-authoring';

const editor = definePrototype({
  name: 'duostrap-combobox-input',
  setup(def) {
    const behavior = asComboboxInput();
    def.rule({
      when: () => true,
      style: tw(
        'inline-block box-border h-[30px] w-[220px] min-w-0 rounded-l-[4px] rounded-r-none border border-border px-[6px] py-[4px] text-[14px] font-normal leading-[20px] shadow-[inset_0_1px_1px_rgb(0_0_0/7.5%)] outline-none'
      ),
    });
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
          'relative z-[2] outline-none border-[rgb(82_168_236/80%)] shadow-[inset_0_1px_1px_rgb(0_0_0/7.5%),0_0_8px_rgb(82_168_236/60%)]'
        ),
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
editor.modules = asComboboxInput.modules;
export default editor as Prototype<ComboboxInputProps, ComboboxInputExposes>;
