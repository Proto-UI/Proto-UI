import type { Prototype } from '@proto.ui/core';
import type {
  PopoverRootExposes,
  PopoverContentExposes,
  PopoverRootProps,
  PopoverDescriptionExposes,
  PopoverDescriptionProps,
  PopoverTitleExposes,
  PopoverTitleProps,
} from '@proto.ui/prototypes-base/popover';
import type { PopoverContentProps } from './types';
import popoverRootProto from './root.proto';
import popoverContentProto from './content.proto';
import popoverTitleProto from './title.proto';
import popoverDescriptionProto from './description.proto';

export const popoverRoot: Prototype<PopoverRootProps, PopoverRootExposes> =
  popoverRootProto as Prototype<PopoverRootProps, PopoverRootExposes>;
export { default as popoverTrigger } from './trigger.proto';
export const popoverContent: Prototype<PopoverContentProps, PopoverContentExposes> =
  popoverContentProto as Prototype<PopoverContentProps, PopoverContentExposes>;
export const popoverTitle: Prototype<PopoverTitleProps, PopoverTitleExposes> =
  popoverTitleProto as Prototype<PopoverTitleProps, PopoverTitleExposes>;
export const popoverDescription: Prototype<PopoverDescriptionProps, PopoverDescriptionExposes> =
  popoverDescriptionProto as Prototype<PopoverDescriptionProps, PopoverDescriptionExposes>;
export { default as popoverClose } from './close.proto';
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
