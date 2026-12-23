import type { Prototype } from '@proto.ui/core';
import toggleProto from './toggle.proto';
import type { ToggleProjectionProps, ToggleExposes } from './types';

const liquidGlassToggle: Prototype<ToggleProjectionProps, ToggleExposes> = toggleProto as Prototype<
  ToggleProjectionProps,
  ToggleExposes
>;

export { liquidGlassToggle };
export default liquidGlassToggle;
export type { ToggleProjectionProps, ToggleExposes };
