import type { Prototype } from '@proto.ui/core';
import { BrutalistBadgeRoot as badgeProto } from './root.proto';
import type {
  BrutalistBadgeRootExposes,
  BrutalistBadgeRootProps,
  BrutalistBadgeTone,
} from './types';

export const BrutalistBadgeRoot: Prototype<BrutalistBadgeRootProps, BrutalistBadgeRootExposes> =
  badgeProto as Prototype<BrutalistBadgeRootProps, BrutalistBadgeRootExposes>;

export { BrutalistBadgeRoot as brutalistBadgeRoot };
export type { BrutalistBadgeRootProps, BrutalistBadgeRootExposes, BrutalistBadgeTone };
