import type { Prototype } from '@proto.ui/core';
import type {
  PopoverRootExposes,
  PopoverContentExposes,
  PopoverTriggerExposes,
  PopoverCloseExposes,
  PopoverDescriptionExposes,
  PopoverTitleExposes,
} from '@proto.ui/prototypes-base/popover';
import type { PopoverRootProps, PopoverContentProps } from './types';
import popoverRootProto from './root.proto';
import popoverContentProto from './content.proto';
import popoverTitleProto from './title.proto';
import popoverDescriptionProto from './description.proto';
import popoverTriggerProto from './trigger.proto';
import popoverCloseProto from './close.proto';
import type {
  PopoverCloseProps,
  PopoverDescriptionProps,
  PopoverTitleProps,
  PopoverTriggerProps,
} from './types';

export const popoverRoot: Prototype<PopoverRootProps, PopoverRootExposes> =
  popoverRootProto as Prototype<PopoverRootProps, PopoverRootExposes>;
export const popoverTrigger: Prototype<PopoverTriggerProps, PopoverTriggerExposes> =
  popoverTriggerProto as Prototype<PopoverTriggerProps, PopoverTriggerExposes>;
export const popoverContent: Prototype<PopoverContentProps, PopoverContentExposes> =
  popoverContentProto as Prototype<PopoverContentProps, PopoverContentExposes>;
export const popoverTitle: Prototype<PopoverTitleProps, PopoverTitleExposes> =
  popoverTitleProto as Prototype<PopoverTitleProps, PopoverTitleExposes>;
export const popoverDescription: Prototype<PopoverDescriptionProps, PopoverDescriptionExposes> =
  popoverDescriptionProto as Prototype<PopoverDescriptionProps, PopoverDescriptionExposes>;
export const popoverClose: Prototype<PopoverCloseProps, PopoverCloseExposes> =
  popoverCloseProto as Prototype<PopoverCloseProps, PopoverCloseExposes>;
export default popoverRoot;
export type {
  PopoverRootExposes,
  PopoverTriggerExposes,
  PopoverContentExposes,
  PopoverTitleExposes,
  PopoverDescriptionExposes,
  PopoverCloseExposes,
} from '@proto.ui/prototypes-base/popover';
export type {
  PopoverRootProps,
  PopoverTriggerProps,
  PopoverContentProps,
  PopoverTitleProps,
  PopoverDescriptionProps,
  PopoverCloseProps,
} from './types';
