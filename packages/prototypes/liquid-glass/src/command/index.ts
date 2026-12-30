import type { Prototype } from '@proto.ui/core';
import type * as Contracts from '@proto.ui/prototypes-base/command';
import commandRootProto from './root.proto';
import commandInputProto from './input.proto';
import commandContentProto from './content.proto';
import commandItemProto from './item.proto';
import commandEmptyProto from './empty.proto';
import commandGroupProto from './group.proto';
import commandLabelProto from './label.proto';
import commandSeparatorProto from './separator.proto';

export const commandRoot = commandRootProto as Prototype<
  Contracts.CommandRootProps,
  Contracts.CommandRootExposes
>;
export const commandInput = commandInputProto as Prototype<
  Contracts.CommandInputProps,
  Contracts.CommandInputExposes
>;
export const commandContent = commandContentProto as Prototype<
  Contracts.CommandContentProps,
  Contracts.CommandContentExposes
>;
export const commandItem = commandItemProto as Prototype<
  Contracts.CommandItemProps,
  Contracts.CommandItemExposes
>;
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

export { commandRootProto as default };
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
