import { definePrototype, tw, type Prototype } from '@proto.ui/core/authoring';
import { asCommandContent, type CommandContentExposes } from '@proto.ui/prototypes-base/command';
import type { CommandContentProps } from './types';
import { setupCommandPartPaint } from './visual';
export default definePrototype({
  name: 'shadcn-command-content',
  setup(def) {
    asCommandContent();
    setupCommandPartPaint(def, 'list');
    def.rule({
      when: () => true,
      style: tw('min-h-0 min-w-0 w-full overflow-x-hidden overflow-y-auto'),
    });
    return (r) => r.slot();
  },
}) as Prototype<CommandContentProps, CommandContentExposes>;
