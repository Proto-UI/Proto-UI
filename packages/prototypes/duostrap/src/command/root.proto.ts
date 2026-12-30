import type { Prototype } from '@proto.ui/core';
import { definePrototype, tw } from '@proto.ui/core/authoring';
import {
  asCommandRoot,
  type CommandRootProps,
  type CommandRootExposes,
} from '@proto.ui/prototypes-base/command';

export default definePrototype({
  name: 'duostrap-command-root',
  setup(def) {
    asCommandRoot();
    // Command is an inline Proto extension, not the historical Typeahead plugin.
    def.rule({
      when: () => true,
      style: tw('relative flex min-w-0 w-full flex-col items-stretch gap-[6px]'),
    });
    return (r) => r.slot();
  },
}) as Prototype<CommandRootProps, CommandRootExposes>;
