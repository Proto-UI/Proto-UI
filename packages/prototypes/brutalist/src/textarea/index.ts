import type { Prototype } from '@proto.ui/core';
import root from './root.proto';
import type { BrutalistTextareaRootExposes, BrutalistTextareaRootProps } from './types';

export const BrutalistTextareaRoot: Prototype<
  BrutalistTextareaRootProps,
  BrutalistTextareaRootExposes
> = root as unknown as Prototype<BrutalistTextareaRootProps, BrutalistTextareaRootExposes>;
export const brutalistTextareaRoot = BrutalistTextareaRoot;
export default BrutalistTextareaRoot;
export type { BrutalistTextareaRootExposes, BrutalistTextareaRootProps } from './types';
