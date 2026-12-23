import type { Prototype } from '@proto.ui/core';
import imageProto from './root.proto';
import type {
  BrutalistImageRootExposes,
  BrutalistImageRootProps,
  BrutalistImageRootStateHandles,
} from './types';

export const BrutalistImageRoot: Prototype<BrutalistImageRootProps, BrutalistImageRootExposes> =
  imageProto as Prototype<BrutalistImageRootProps, BrutalistImageRootExposes>;

export { BrutalistImageRoot as brutalistImageRoot };
export type { BrutalistImageRootProps, BrutalistImageRootExposes, BrutalistImageRootStateHandles };
