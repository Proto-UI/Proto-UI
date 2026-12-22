import type { Prototype } from '@proto.ui/core';
import toggleProto, { asToggle } from './toggle.proto';
import type { ToggleExposes, ToggleProps } from './types';

const toggle: Prototype<ToggleProps, ToggleExposes> = toggleProto as Prototype<
  ToggleProps,
  ToggleExposes
>;

export { asToggle, toggle };
export default toggle;
export type { ToggleProps, ToggleExposes, ToggleStateHandles, ToggleAsHookContract } from './types';
