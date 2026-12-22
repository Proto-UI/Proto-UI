import type { Prototype } from '@proto.ui/core';
import { BrutalistSeparatorRoot as separatorProto } from './root.proto';
import type { BrutalistSeparatorRootExposes, BrutalistSeparatorRootProps } from './types';

export const BrutalistSeparatorRoot: Prototype<
  BrutalistSeparatorRootProps,
  BrutalistSeparatorRootExposes
> = separatorProto as Prototype<BrutalistSeparatorRootProps, BrutalistSeparatorRootExposes>;

export { BrutalistSeparatorRoot as brutalistSeparatorRoot };
export type { BrutalistSeparatorRootProps, BrutalistSeparatorRootExposes };
