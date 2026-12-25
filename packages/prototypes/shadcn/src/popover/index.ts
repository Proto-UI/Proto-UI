import type { Prototype } from '@proto.ui/core';
import type {
  PopoverTriggerExposes,
  PopoverCloseExposes,
  PopoverDescriptionExposes,
  PopoverTitleExposes,
} from '@proto.ui/prototypes-base/popover';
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

export { default as popoverRoot } from './root.proto';
export const popoverTrigger: Prototype<PopoverTriggerProps, PopoverTriggerExposes> =
  popoverTriggerProto as Prototype<PopoverTriggerProps, PopoverTriggerExposes>;
export { default as popoverContent } from './content.proto';
export const popoverTitle: Prototype<PopoverTitleProps, PopoverTitleExposes> =
  popoverTitleProto as Prototype<PopoverTitleProps, PopoverTitleExposes>;
export const popoverDescription: Prototype<PopoverDescriptionProps, PopoverDescriptionExposes> =
  popoverDescriptionProto as Prototype<PopoverDescriptionProps, PopoverDescriptionExposes>;
export const popoverClose: Prototype<PopoverCloseProps, PopoverCloseExposes> =
  popoverCloseProto as Prototype<PopoverCloseProps, PopoverCloseExposes>;
export { default } from './root.proto';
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
