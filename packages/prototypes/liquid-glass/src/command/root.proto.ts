import { definePrototype, tw, type Prototype } from '@proto.ui/core/authoring';
import {
  asCommandRoot,
  type CommandRootProps,
  type CommandRootExposes,
} from '@proto.ui/prototypes-base/command';

export default definePrototype({
  name: 'liquid-glass-command-root',
  setup(def) {
    asCommandRoot();
    def.rule({
      when: () => true,
      style: tw('relative flex h-full min-h-0 min-w-0 w-full flex-col gap-2 font-sans text-foreground'),
    });
    return (r) => r.slot();
  },
}) as Prototype<CommandRootProps, CommandRootExposes>;
