import type { Prototype } from '@proto.ui/core';
import type {
  PopoverTriggerExposes,
  PopoverCloseExposes,
  PopoverRootExposes,
  PopoverContentExposes,
  PopoverRootProps,
  PopoverDescriptionExposes,
  PopoverDescriptionProps,
  PopoverTitleExposes,
  PopoverTitleProps,
} from '@proto.ui/prototypes-base/popover';
import popoverTriggerProto from './trigger.proto';
import popoverCloseProto from './close.proto';
import type { PopoverContentProps, PopoverTriggerProps, PopoverCloseProps } from './types';
import popoverRootProto from './root.proto';
import popoverContentProto from './content.proto';
import popoverTitleProto from './title.proto';
import popoverDescriptionProto from './description.proto';

export const popoverRoot: Prototype<PopoverRootProps, PopoverRootExposes> =
  popoverRootProto as Prototype<PopoverRootProps, PopoverRootExposes>;
export const popoverTrigger = popoverTriggerProto as Prototype<
  PopoverTriggerProps,
  PopoverTriggerExposes
>;
export const popoverContent: Prototype<PopoverContentProps, PopoverContentExposes> =
  popoverContentProto as Prototype<PopoverContentProps, PopoverContentExposes>;
export const popoverTitle: Prototype<PopoverTitleProps, PopoverTitleExposes> =
  popoverTitleProto as Prototype<PopoverTitleProps, PopoverTitleExposes>;
export const popoverDescription: Prototype<PopoverDescriptionProps, PopoverDescriptionExposes> =
  popoverDescriptionProto as Prototype<PopoverDescriptionProps, PopoverDescriptionExposes>;
export const popoverClose = popoverCloseProto as Prototype<PopoverCloseProps, PopoverCloseExposes>;
export default popoverRoot;
export type {
  PopoverRootProps,
  PopoverRootExposes,
  PopoverTriggerExposes,
  PopoverContentExposes,
  PopoverTitleProps,
  PopoverTitleExposes,
  PopoverDescriptionProps,
  PopoverDescriptionExposes,
  PopoverCloseExposes,
} from '@proto.ui/prototypes-base/popover';
export type {
  LiquidGlassMaterialMode,
  LiquidGlassProminence,
  PopoverContentProps,
  PopoverTriggerProps,
  PopoverCloseProps,
} from './types';
