import type { Prototype } from '@proto.ui/core';
import { definePrototype, tw } from '@proto.ui/core/authoring';
import {
  asCommandItem,
  type CommandItemProps,
  type CommandItemExposes,
} from '@proto.ui/prototypes-base/command';
import { useVisualRules } from '../select/visual-authoring';

export default definePrototype({
  name: 'duostrap-command-item',
  setup(def) {
    const behavior = asCommandItem();
    def.rule({
      when: () => true,
      style: tw(
        'flex min-w-0 items-center gap-[8px] cursor-pointer select-none px-[14px] py-[4px] text-[14px] font-normal leading-[20px] text-foreground'
      ),
    });
    useVisualRules([
      {
        when: (w) => w.state(behavior.getState!('disabled')!).eq(true),
        style: tw('text-[#999] cursor-default'),
      },
      {
        when: (w) =>
          w.all(
            w.state(behavior.getState!('active')!).eq(true),
            w.state(behavior.getState!('disabled')!).eq(false)
          ),
        style: tw('bg-[linear-gradient(#08c,#0077b3)] text-primary-foreground'),
      },
      {
        when: (w) => w.state(behavior.getState!('selected')!).eq(true),
        style: tw('font-bold'),
      },
    ]);
    return (r) => r.slot();
  },
}) as unknown as Prototype<CommandItemProps, CommandItemExposes>;
