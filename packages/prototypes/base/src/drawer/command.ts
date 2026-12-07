import type { DefHandle } from '@proto.ui/core';
import {
  setupOverlayCommand,
  type CommandSubstrateProps,
  type OverlayCommandSubstrate,
} from '../behaviors/command-substrate';

export type DrawerCommand = OverlayCommandSubstrate;

/**
 * Drawer-owned command substrate shared by Trigger and Close. It deliberately
 * consumes core/privileged capabilities rather than the Button prototype
 * protocol, preserving independent Base prototype ownership.
 */
export function setupDrawerCommand(
  def: DefHandle<CommandSubstrateProps, any>,
  reasonPrefix: string
): DrawerCommand {
  return setupOverlayCommand(def, reasonPrefix);
}
