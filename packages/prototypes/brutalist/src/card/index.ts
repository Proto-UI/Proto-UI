// P-BRUTALIST-CARD-REDUCED-ANATOMY
import type { Prototype } from '@proto.ui/core';
import { BrutalistCardRoot as rootProto } from './root.proto';
import { BrutalistCardHeader as headerProto } from './header.proto';
import { BrutalistCardContent as contentProto } from './content.proto';
import { BrutalistCardFooter as footerProto } from './footer.proto';
import type {
  BrutalistCardRootProps,
  BrutalistCardRootExposes,
  BrutalistCardHeaderProps,
  BrutalistCardHeaderExposes,
  BrutalistCardContentProps,
  BrutalistCardContentExposes,
  BrutalistCardFooterProps,
  BrutalistCardFooterExposes,
} from './types';

export const BrutalistCardRoot: Prototype<BrutalistCardRootProps, BrutalistCardRootExposes> =
  rootProto as Prototype<BrutalistCardRootProps, BrutalistCardRootExposes>;
export const BrutalistCardHeader: Prototype<BrutalistCardHeaderProps, BrutalistCardHeaderExposes> =
  headerProto as Prototype<BrutalistCardHeaderProps, BrutalistCardHeaderExposes>;
export const BrutalistCardContent: Prototype<
  BrutalistCardContentProps,
  BrutalistCardContentExposes
> = contentProto as Prototype<BrutalistCardContentProps, BrutalistCardContentExposes>;
export const BrutalistCardFooter: Prototype<BrutalistCardFooterProps, BrutalistCardFooterExposes> =
  footerProto as Prototype<BrutalistCardFooterProps, BrutalistCardFooterExposes>;

export {
  BrutalistCardRoot as brutalistCardRoot,
  BrutalistCardHeader as brutalistCardHeader,
  BrutalistCardContent as brutalistCardContent,
  BrutalistCardFooter as brutalistCardFooter,
};
export type {
  BrutalistCardRootProps,
  BrutalistCardRootExposes,
  BrutalistCardHeaderProps,
  BrutalistCardHeaderExposes,
  BrutalistCardContentProps,
  BrutalistCardContentExposes,
  BrutalistCardFooterProps,
  BrutalistCardFooterExposes,
};
