import type { DefHandle } from '@proto.ui/core';
import {
  setupInteractiveCommand,
  type CommandSubstrateProps,
  type InteractiveCommandSubstrate,
} from '../behaviors/command-substrate';

export type SelectCommand = Omit<InteractiveCommandSubstrate, 'setNavParticipation'>;

export function setupSelectCommand(
  def: DefHandle<CommandSubstrateProps, any>,
  reasonPrefix: string
): SelectCommand {
  const { setNavParticipation: _unused, ...command } = setupInteractiveCommand(def, reasonPrefix);
  return command;
}
