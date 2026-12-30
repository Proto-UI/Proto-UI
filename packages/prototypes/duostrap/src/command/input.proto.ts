import type { Prototype } from '@proto.ui/core';
import { definePrototype, tw } from '@proto.ui/core/authoring';
import {
  asCommandInput,
  type CommandInputProps,
  type CommandInputExposes,
} from '@proto.ui/prototypes-base/command';
import { useVisualRules } from '../select/visual-authoring';

const editor = definePrototype({
  name: 'duostrap-command-input',
  setup(def) {
    const behavior = asCommandInput();
    def.rule({
      when: () => true,
      style: tw(
        'block box-border h-[30px] w-full min-w-0 rounded-[4px] border border-border px-[8px] py-[4px] text-[14px] font-normal leading-[20px] shadow-[inset_0_1px_1px_rgb(0_0_0/7.5%)]'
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
          'outline-none border-[rgb(82_168_236/80%)] shadow-[inset_0_1px_1px_rgb(0_0_0/7.5%),0_0_8px_rgb(82_168_236/60%)]'
        ),
      },
      {
        when: (w) => w.state(behavior.getState!('focusVisible')!).eq(true),
        style: tw('forced-colors-focus-outline'),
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
editor.modules = asCommandInput.modules;
export default editor as Prototype<CommandInputProps, CommandInputExposes>;
