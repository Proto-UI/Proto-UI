import type { Prototype } from '@proto.ui/core';
import { definePrototype, tw } from '@proto.ui/core/authoring';
import {
  asCommandContent,
  type CommandContentProps,
  type CommandContentExposes,
} from '@proto.ui/prototypes-base/command';

export default definePrototype({
  name: 'duostrap-command-content',
  setup(def) {
    asCommandContent();
    def.rule({
      when: () => true,
      style: tw(
        'w-full min-w-[160px] max-h-[300px] overflow-x-hidden overflow-y-auto rounded-[6px] border border-[rgb(0_0_0/20%)] bg-background bg-clip-padding text-foreground py-[5px] shadow-[0_5px_10px_rgb(0_0_0/20%)]'
      ),
    });
    return (r) => r.slot();
  },
}) as Prototype<CommandContentProps, CommandContentExposes>;
