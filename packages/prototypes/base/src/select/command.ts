import { asFocusable } from '@proto.ui/hooks';
import type { DefHandle } from '@proto.ui/core';
import {
  projectInteractiveCommand,
  type CommandSubstrateProps,
  type InteractiveCommandSubstrate,
} from '../behaviors/command-substrate';

export type SelectCommand = Omit<InteractiveCommandSubstrate, 'setNavParticipation'>;

export function setupSelectCommand(
  def: DefHandle<CommandSubstrateProps, any>,
  reasonPrefix: string
): SelectCommand {
  const { setNavParticipation: _unused, ...command } = projectInteractiveCommand(
    def,
    asFocusable(),
    reasonPrefix
  );
  return command;
}
