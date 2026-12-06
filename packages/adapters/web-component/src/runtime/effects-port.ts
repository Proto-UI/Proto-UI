import { createWebTokenEffectsPort } from '@proto.ui/adapter-base';
import type { EffectsPort } from '@proto.ui/core';

import { type OwnedTokenApplier } from '../feedback-style';

export function createWebEffectsPort(applier: OwnedTokenApplier): EffectsPort {
  return createWebTokenEffectsPort((tokens) => applier.apply(tokens));
}
