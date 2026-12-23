// P-SHADCN-CARD-ANATOMY: title/description and actions remain ordinary composition.
import type { Prototype } from '@proto.ui/core';
import { ShadcnCardRoot as rootProto } from './root.proto';
import { ShadcnCardHeader as headerProto } from './header.proto';
import { ShadcnCardContent as contentProto } from './content.proto';
import { ShadcnCardFooter as footerProto } from './footer.proto';
import type {
  ShadcnCardRootProps,
  ShadcnCardRootExposes,
  ShadcnCardHeaderProps,
  ShadcnCardHeaderExposes,
  ShadcnCardContentProps,
  ShadcnCardContentExposes,
  ShadcnCardFooterProps,
  ShadcnCardFooterExposes,
} from './types';

export const ShadcnCardRoot: Prototype<ShadcnCardRootProps, ShadcnCardRootExposes> =
  rootProto as Prototype<ShadcnCardRootProps, ShadcnCardRootExposes>;
export const ShadcnCardHeader: Prototype<ShadcnCardHeaderProps, ShadcnCardHeaderExposes> =
  headerProto as Prototype<ShadcnCardHeaderProps, ShadcnCardHeaderExposes>;
export const ShadcnCardContent: Prototype<ShadcnCardContentProps, ShadcnCardContentExposes> =
  contentProto as Prototype<ShadcnCardContentProps, ShadcnCardContentExposes>;
export const ShadcnCardFooter: Prototype<ShadcnCardFooterProps, ShadcnCardFooterExposes> =
  footerProto as Prototype<ShadcnCardFooterProps, ShadcnCardFooterExposes>;

export {
  ShadcnCardRoot as shadcnCardRoot,
  ShadcnCardHeader as shadcnCardHeader,
  ShadcnCardContent as shadcnCardContent,
  ShadcnCardFooter as shadcnCardFooter,
};
export type {
  ShadcnCardRootProps,
  ShadcnCardRootExposes,
  ShadcnCardHeaderProps,
  ShadcnCardHeaderExposes,
  ShadcnCardContentProps,
  ShadcnCardContentExposes,
  ShadcnCardFooterProps,
  ShadcnCardFooterExposes,
};
