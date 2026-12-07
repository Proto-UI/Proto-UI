import type { DefHandle } from '@proto.ui/core';
import {
  setupInteractiveCommand,
  type CommandSubstrateProps,
  type InteractiveCommandOptions,
  type InteractiveCommandSubstrate,
} from '../behaviors/command-substrate';

export type DropdownCommand = Omit<InteractiveCommandSubstrate, 'resetInteraction'>;

/** Dropdown-owned command substrate shared by Trigger and Item. */
export function setupDropdownCommand(
  def: DefHandle<CommandSubstrateProps, any>,
  reasonPrefix: string,
  options?: InteractiveCommandOptions
): DropdownCommand {
  // P-BASE-DROPDOWN-MENU-PROTOCOL-INDEPENDENCE
  // P-BASE-DROPDOWN-MENU-TRIGGER-COMMAND, P-BASE-DROPDOWN-MENU-ITEM-DISABLED
  const { resetInteraction: _unused, ...command } = setupInteractiveCommand(
    def,
    reasonPrefix,
    options
  );
  return command;
}
