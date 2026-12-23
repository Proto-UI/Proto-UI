import type { Prototype } from '@proto.ui/core';
import { BrutalistSpinnerRoot as spinnerProto } from './root.proto';
import type {
  BrutalistSpinnerRootExposes,
  BrutalistSpinnerRootProps,
  BrutalistSpinnerSize,
} from './types';

export const BrutalistSpinnerRoot: Prototype<
  BrutalistSpinnerRootProps,
  BrutalistSpinnerRootExposes
> = spinnerProto as Prototype<BrutalistSpinnerRootProps, BrutalistSpinnerRootExposes>;

export { BrutalistSpinnerRoot as brutalistSpinnerRoot };
export type { BrutalistSpinnerRootExposes, BrutalistSpinnerRootProps, BrutalistSpinnerSize };
