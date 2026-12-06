import type { DefHandle } from '@proto.ui/core';
import {
  setupOverlayCommand,
  type CommandSubstrateProps,
  type OverlayCommandSubstrate,
} from '../behaviors/command-substrate';

export type PopoverCommand = OverlayCommandSubstrate;

/**
 * Popover-owned command substrate shared by Trigger and Close. It deliberately
 * consumes core/privileged capabilities rather than the Button prototype
 * protocol, preserving independent Base prototype ownership.
 */
export function setupPopoverCommand(
  def: DefHandle<CommandSubstrateProps, any>,
  reasonPrefix: string
): PopoverCommand {
  return setupOverlayCommand(def, reasonPrefix);
}
