import { asFocusable } from '@proto.ui/hooks';
import type { DefHandle } from '@proto.ui/core';
import {
  projectInteractiveCommand,
  type CommandSubstrateProps,
  type InteractiveCommandOptions,
  type InteractiveCommandSubstrate,
} from '../behaviors/command-substrate';

export type DropdownCommand = Omit<InteractiveCommandSubstrate, 'resetInteraction'>;

/** Dropdown-owned command substrate of Item. */
export function setupDropdownCommand(
  def: DefHandle<CommandSubstrateProps, any>,
  reasonPrefix: string,
  options?: InteractiveCommandOptions
): DropdownCommand {
  // P-BASE-DROPDOWN-MENU-PROTOCOL-INDEPENDENCE
  // P-BASE-DROPDOWN-MENU-ITEM-DISABLED
  const { resetInteraction: _unused, ...command } = projectInteractiveCommand(
    def,
    asFocusable(),
    reasonPrefix,
    options
  );
  return command;
}
