import type { Prototype } from '@proto.ui/core';
import toggleProto from './toggle.proto';
import type {
  BrutalistToggleAsHookContract,
  BrutalistToggleExposes,
  BrutalistToggleProps,
  BrutalistToggleSize,
  BrutalistToggleStateHandles,
} from './types';

const brutalistToggle: Prototype<BrutalistToggleProps, BrutalistToggleExposes> =
  toggleProto as Prototype<BrutalistToggleProps, BrutalistToggleExposes>;

export { brutalistToggle };
export default brutalistToggle;
export type {
  BrutalistToggleAsHookContract,
  BrutalistToggleExposes,
  BrutalistToggleProps,
  BrutalistToggleSize,
  BrutalistToggleStateHandles,
};
