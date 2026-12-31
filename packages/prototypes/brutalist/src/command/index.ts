import type { Prototype } from '@proto.ui/core';
import type * as Contracts from '@proto.ui/prototypes-base/command';
import commandEmptyProto from './empty.proto';
import commandGroupProto from './group.proto';
import commandLabelProto from './label.proto';
import commandSeparatorProto from './separator.proto';
import commandDialogContentProto from './dialog-content.proto';
import type { DialogContentExposes } from '@proto.ui/prototypes-base/dialog';

export { default as commandRoot } from './root.proto';
export { default as commandInput } from './input.proto';
export { default as commandContent } from './content.proto';
export { default as commandItem } from './item.proto';
export const commandEmpty = commandEmptyProto as Prototype<
  Contracts.CommandEmptyProps,
  Contracts.CommandEmptyExposes
>;

export const commandGroup = commandGroupProto as Prototype<
  Contracts.CommandGroupProps,
  Contracts.CommandGroupExposes
>;
export const commandLabel = commandLabelProto as Prototype<
  Contracts.CommandLabelProps,
  Contracts.CommandLabelExposes
>;
export const commandSeparator = commandSeparatorProto as Prototype<
  Contracts.CommandSeparatorProps,
  Contracts.CommandSeparatorExposes
>;

export { default } from './root.proto';
export type {
  CommandRootProps,
  CommandRootExposes,
  CommandInputProps,
  CommandInputExposes,
  CommandContentProps,
  CommandContentExposes,
  CommandItemProps,
  CommandItemExposes,
  CommandEmptyProps,
  CommandEmptyExposes,
  CommandGroupProps,
  CommandGroupExposes,
  CommandLabelProps,
  CommandLabelExposes,
  CommandSeparatorProps,
  CommandSeparatorExposes,
} from '@proto.ui/prototypes-base/command';

export interface CommandDialogContentProps {}
export type CommandDialogContentExposes = Pick<
  DialogContentExposes,
  'open' | 'transitionState' | 'isPresent'
>;
export const commandDialogContent: Prototype<
  CommandDialogContentProps,
  CommandDialogContentExposes
> = commandDialogContentProto as Prototype<CommandDialogContentProps, CommandDialogContentExposes>;
