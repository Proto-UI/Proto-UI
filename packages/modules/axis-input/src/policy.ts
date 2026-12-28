import type { AxisInputConfig } from '@proto.ui/core';

export function validateAxisPolicy(patch: Partial<AxisInputConfig>): void {
  if (
    patch.activation !== undefined &&
    patch.activation !== 'immediate' &&
    patch.activation !== 'directional'
  )
    throw new TypeError('[AxisInput] Invalid activation policy.');
  if (
    patch.contactBasis !== undefined &&
    patch.contactBasis !== 'preserve-start' &&
    patch.contactBasis !== 'cancel-on-extent-change'
  ) {
    throw new TypeError('[AxisInput] Invalid contactBasis policy.');
  }
}

export function sameAxisTargets(a?: readonly unknown[], b?: readonly unknown[]): boolean {
  return (a?.length ?? 0) === (b?.length ?? 0) && !a?.some((target, i) => target !== b?.[i]);
}
