import type { Prototype } from '@proto.ui/core';
import root from './root.proto';
import type { BrutalistInputRootExposes, BrutalistInputRootProps } from './types';

export const BrutalistInputRoot: Prototype<BrutalistInputRootProps, BrutalistInputRootExposes> =
  root as unknown as Prototype<BrutalistInputRootProps, BrutalistInputRootExposes>;
export const brutalistInputRoot = BrutalistInputRoot;
export default BrutalistInputRoot;
export type { BrutalistInputRootProps, BrutalistInputRootExposes } from './types';
