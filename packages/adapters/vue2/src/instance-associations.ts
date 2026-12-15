import { validateInstanceAssociations, type InstanceAssociations } from '@proto.ui/core';
import { isVue2Observed, type Vue2Observable } from './observed';

/** Strip only the owning Vue2 runtime's proven reactive-wrapper metadata. */
export function normalizeVue2InstanceAssociations(
  input: unknown,
  observable: Vue2Observable | undefined
): InstanceAssociations {
  if (!input || typeof input !== 'object') return validateInstanceAssociations(input);
  if (
    !isVue2Observed(input, observable) ||
    Object.getPrototypeOf(input) !== Object.prototype ||
    Object.getOwnPropertySymbols(input).length ||
    Object.getOwnPropertyNames(input).some((key) => key !== 'controlLabel' && key !== '__ob__')
  )
    return validateInstanceAssociations(input);

  // Read from the original wrapper so Vue dependency tracking, getter receiver
  // and the original thrown error survive normalization.
  return validateInstanceAssociations(
    Object.hasOwn(input, 'controlLabel')
      ? { controlLabel: Reflect.get(input, 'controlLabel', input) }
      : {}
  );
}
