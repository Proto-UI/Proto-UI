import { asFocusable } from '@proto.ui/hooks';
import type { DefHandle } from '@proto.ui/core';
import {
  projectInteractiveCommand,
  type CommandSubstrateProps,
  type InteractiveCommandOptions,
  type InteractiveCommandSubstrate,
} from '../behaviors/command-substrate';

export type ContextMenuCommand = Omit<InteractiveCommandSubstrate, 'resetInteraction'>;

/** ContextMenu-owned command substrate shared by Trigger and Item. */
export function setupContextMenuCommand(
  def: DefHandle<CommandSubstrateProps, any>,
  reasonPrefix: string,
  options?: InteractiveCommandOptions
): ContextMenuCommand {
  const { resetInteraction: _unused, ...command } = projectInteractiveCommand(
    def,
    asFocusable(),
    reasonPrefix,
    options
  );
  return command;
}
