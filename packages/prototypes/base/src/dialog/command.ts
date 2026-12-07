import type { DefHandle } from '@proto.ui/core';
import {
  setupOverlayCommand,
  type CommandSubstrateProps,
  type OverlayCommandSubstrate,
} from '../behaviors/command-substrate';

export type DialogCommand = OverlayCommandSubstrate;

/**
 * Dialog-owned command substrate shared by Trigger and Close. It deliberately
 * consumes core/privileged capabilities rather than the Button prototype
 * protocol, preserving independent Base prototype ownership.
 */
export function setupDialogCommand(
  def: DefHandle<CommandSubstrateProps, any>,
  reasonPrefix: string
): DialogCommand {
  // P-BASE-DIALOG-TRIGGER-NO-BUTTON-DEPENDENCY, P-BASE-DIALOG-CLOSE-NO-BUTTON-DEPENDENCY
  // P-BASE-DIALOG-TRIGGER-COMMAND, P-BASE-DIALOG-CLOSE-COMMAND, P-BASE-DIALOG-TRIGGER-DISABLED, P-BASE-DIALOG-CLOSE-DISABLED
  return setupOverlayCommand(def, reasonPrefix);
}
