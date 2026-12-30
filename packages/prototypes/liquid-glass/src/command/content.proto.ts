import { definePrototype, tw, type Prototype } from '@proto.ui/core/authoring';
import {
  asCommandContent,
  type CommandContentProps,
  type CommandContentExposes,
} from '@proto.ui/prototypes-base/command';

export type { CommandContentProps };

export default definePrototype({
  name: 'liquid-glass-command-content',
  setup(def) {
    asCommandContent();
    // The command list is ordinary content-layer paint; a containing dialog owns glass.
    const reducedTransparency = def.meta.preference('preference.reducedTransparency');
    def.rule({
      when: () => true,
      style: tw(
        'min-h-0 min-w-0 w-full max-h-80 overflow-x-hidden overflow-y-auto rounded-2xl border border-border bg-secondary p-1 text-secondary-foreground shadow-md'
      ),
    });
    def.rule({
      when: (read) => read.get(reducedTransparency) === 'reduce',
      style: tw('shadow-none'),
    });
    return (r) => r.slot();
  },
}) as Prototype<CommandContentProps, CommandContentExposes>;
