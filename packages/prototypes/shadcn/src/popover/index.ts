import type { Prototype } from '@proto.ui/core';
import type {
  PopoverDescriptionExposes,
  PopoverTitleExposes,
} from '@proto.ui/prototypes-base/popover';
import popoverTitleProto from './title.proto';
import popoverDescriptionProto from './description.proto';
import type { PopoverDescriptionProps, PopoverTitleProps } from './types';

export { default as popoverRoot } from './root.proto';
export { default as popoverTrigger } from './trigger.proto';
export { default as popoverContent } from './content.proto';
export const popoverTitle: Prototype<PopoverTitleProps, PopoverTitleExposes> =
  popoverTitleProto as Prototype<PopoverTitleProps, PopoverTitleExposes>;
export const popoverDescription: Prototype<PopoverDescriptionProps, PopoverDescriptionExposes> =
  popoverDescriptionProto as Prototype<PopoverDescriptionProps, PopoverDescriptionExposes>;
export { default as popoverClose } from './close.proto';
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
