import { createContextKey } from '@proto.ui/core/authoring';
import type { ContextKey as LegacyContextKey } from '@proto.ui/types';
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

/**
 * The same key object, typed for the 0.3 parts that still provide it.
 *
 * Both `createContextKey` factories allocate the identical
 * `{ __brand: 'ContextKey', debugName }` handle and context lookup is by handle
 * identity, so a 0.4 prototype and a 0.3 prototype share this one key. Only the
 * static handle type differs: 0.3 brands it as the legacy core handle.
 * A parallel `_04` key would not see the 0.3 Field Switch Root's provision, so
 * the bridge stays here, next to the key it retypes.
 */
export const SWITCH_VISUAL = SWITCH_VISUAL_04 as unknown as LegacyContextKey<SwitchVisual>;

export function normalizeSwitchSize(value: string): ShadcnSwitchSize {
  return value === 'sm' ? 'sm' : 'default';
}

/** From this percentage of the travel the Switch shows its checked colours. */
export const SHOWN_ON = 50;
