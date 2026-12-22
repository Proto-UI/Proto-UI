import type { Prototype } from '@proto.ui/core';
import { BrutalistSkeletonRoot as skeletonProto } from './root.proto';
import type { BrutalistSkeletonRootExposes, BrutalistSkeletonRootProps } from './types';

export const BrutalistSkeletonRoot: Prototype<
  BrutalistSkeletonRootProps,
  BrutalistSkeletonRootExposes
> = skeletonProto as Prototype<BrutalistSkeletonRootProps, BrutalistSkeletonRootExposes>;

export { BrutalistSkeletonRoot as brutalistSkeletonRoot };
export type { BrutalistSkeletonRootProps, BrutalistSkeletonRootExposes };
