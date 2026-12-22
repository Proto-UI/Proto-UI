import type { Prototype } from '@proto.ui/core';
import toggleProto from './toggle.proto';
import type {
  ShadcnToggleAsHookContract,
  ShadcnToggleExposes,
  ShadcnToggleProps,
  ShadcnToggleStateHandles,
} from './types';

const shadcnToggle: Prototype<ShadcnToggleProps, ShadcnToggleExposes> = toggleProto as Prototype<
  ShadcnToggleProps,
  ShadcnToggleExposes
>;

export { shadcnToggle };
export default shadcnToggle;
export type {
  ShadcnToggleProps,
  ShadcnToggleExposes,
  ShadcnToggleStateHandles,
  ShadcnToggleAsHookContract,
};
