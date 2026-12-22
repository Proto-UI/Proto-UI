import type { Prototype } from '@proto.ui/core';
import type { ToggleExposes, ToggleProps } from '@proto.ui/prototypes-base/toggle';
import toggleProto, { type DuostrapToggleSize, type DuostrapToggleVariant } from './toggle.proto';

export interface DuostrapToggleProps extends ToggleProps {
  variant?: DuostrapToggleVariant;
  size?: DuostrapToggleSize;
}

const toggle: Prototype<DuostrapToggleProps, ToggleExposes> = toggleProto as Prototype<
  DuostrapToggleProps,
  ToggleExposes
>;

export { toggle };
export default toggle;
export type { ToggleProps, ToggleExposes };
