import { createContextKey } from '@proto.ui/core';
import type { ContextKey as AuthoringContextKey } from '@proto.ui/core/authoring';
import type { ShadcnStyleId } from '../style-scope';
import type { ShadcnSwitchSize } from './types';

export type SwitchVisual = {
  size: ShadcnSwitchSize;
  style: ShadcnStyleId;
};

// P-SHADCN-SWITCH-VISUAL-SIZE-OWNER: notification, never owner authority.
// The resolved style is the actual Switch Root's paint selection; every
// supported profile reaches the Thumb through this same channel.
export const SWITCH_VISUAL = createContextKey<SwitchVisual>('shadcn-switch-visual');

/**
 * The same key object, typed for the 0.4 authoring API.
 *
 * Both `createContextKey` factories allocate the identical
 * `{ __brand: 'ContextKey', debugName }` handle and context lookup is by handle
 * identity, so a 0.4 prototype and a 0.3 prototype share this one key. Only the
 * static handle type differs: 0.4 brands it with the authoring handle symbols.
 * A parallel `_04` key would not see the 0.3 Field Switch Root's provision, so
 * the bridge stays here, next to the key it retypes.
 */
export const SWITCH_VISUAL_04 = SWITCH_VISUAL as unknown as AuthoringContextKey<SwitchVisual>;

export function normalizeSwitchSize(value: unknown): ShadcnSwitchSize {
  return value === 'sm' ? 'sm' : 'default';
}
