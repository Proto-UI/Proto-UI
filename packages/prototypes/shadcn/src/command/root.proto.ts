import { definePrototype, tw, type Prototype } from '@proto.ui/core/authoring';
import { asCommandRoot, type CommandRootExposes } from '@proto.ui/prototypes-base/command';
import type { CommandRootProps } from './types';
import {
  COMMAND_INPUT_PAINT_04,
  type CommandInputPaint04,
  type LegacyCommandInputPaint,
} from './paint-context';
import { COMMAND_INPUT_PAINT, setupCommandPartPaint } from './visual';
export default definePrototype({
  name: 'shadcn-command-root',
  setup(def) {
    asCommandRoot();
    def.context.provide(
      COMMAND_INPUT_PAINT,
      (): LegacyCommandInputPaint => ({
        command: false,
        presentation: 'default',
        legacy: true,
      })
    );
    def.context.provide(
      COMMAND_INPUT_PAINT_04,
      (): CommandInputPaint04 => ({
        command: false,
        presentation: 'default',
      })
    );
    const { presentation } = setupCommandPartPaint(def, 'root', true);
    def.rule({
      when: () => true,
      style: tw(
        'flex h-full min-h-0 w-full flex-col min-w-0 overflow-hidden text-popover-foreground'
      ),
    });
    def.rule({
      when: (read) => read.get(presentation) === 'default',
      style: tw('bg-popover'),
    });
    return (r) => r.slot();
  },
}) as Prototype<CommandRootProps, CommandRootExposes>;
