import { createContextKey } from '@proto.ui/core/authoring';
import type { ShadcnStyleId } from '../style-scope/ids';
import type { ShadcnSwitchSize } from './types';

export type SwitchVisual = {
  size: ShadcnSwitchSize;
  style: ShadcnStyleId;
  /** Anatomy part id of the Root that published this visual; '' until it is known. */
  rootId: string;
};

// P-SHADCN-SWITCH-VISUAL-SIZE-OWNER: notification, never owner authority.
// The resolved style is the actual Switch Root's paint selection; every
// supported profile reaches the Thumb through this same channel.
export const SWITCH_VISUAL_04 = createContextKey<SwitchVisual>('shadcn-switch-visual');

export function normalizeSwitchSize(value: string): ShadcnSwitchSize {
  return value === 'sm' ? 'sm' : 'default';
}

/** From this percentage of the travel the Switch shows its checked colours. */
export const SHOWN_ON = 50;
