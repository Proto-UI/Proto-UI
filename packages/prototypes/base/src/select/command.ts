import type { DefHandle } from '@proto.ui/core';
import {
  projectInteractiveCommand,
  type CommandSubstrateProps,
  type InteractiveCommandSubstrate,
} from '../behaviors/command-projection';

export type SelectCommand = Omit<InteractiveCommandSubstrate, 'setNavParticipation'>;

export function setupSelectCommand(
  def: DefHandle<CommandSubstrateProps, any>,
  reasonPrefix: string
): SelectCommand {
  const { setNavParticipation: _unused, ...command } = projectInteractiveCommand(
    def,
    reasonPrefix
  );
  return command;
}
