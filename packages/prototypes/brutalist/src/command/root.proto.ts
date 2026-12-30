import { definePrototype, tw, type Prototype } from '@proto.ui/core/authoring';
import {
  asCommandRoot,
  type CommandRootProps,
  type CommandRootExposes,
} from '@proto.ui/prototypes-base/command';

export default definePrototype({
  name: 'brutalist-command-root',
  setup(def) {
    asCommandRoot();
    def.rule({
      when: () => true,
      style: tw(
        'flex h-full min-h-0 min-w-0 w-full flex-col overflow-hidden rounded-base border-2 border-border bg-secondary-background text-foreground shadow-[4px_4px_0_0_#000] font-sans font-medium'
      ),
    });
    return (r) => r.slot();
  },
}) as unknown as Prototype<CommandRootProps, CommandRootExposes>;
