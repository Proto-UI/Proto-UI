import { definePrototype, tw, type Prototype } from '@proto.ui/core/authoring';
import {
  asCommandContent,
  type CommandContentProps,
  type CommandContentExposes,
} from '@proto.ui/prototypes-base/command';

export default definePrototype({
  name: 'brutalist-command-content',
  setup(def) {
    asCommandContent();
    def.rule({
      when: () => true,
      style: tw(
        'flex flex-col gap-0.5 min-h-0 min-w-0 w-full max-h-[18.75rem] scroll-py-1.5 overflow-x-hidden overflow-y-auto p-1.5'
      ),
    });
    return (r) => r.slot();
  },
}) as unknown as Prototype<CommandContentProps, CommandContentExposes>;
