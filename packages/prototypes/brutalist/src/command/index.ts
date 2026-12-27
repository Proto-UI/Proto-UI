import type { Prototype } from '@proto.ui/core';
import type * as Contracts from '@proto.ui/prototypes-base/command';
import commandEmptyProto from './empty.proto';
import commandLabelProto from './label.proto';
import commandSeparatorProto from './separator.proto';
import { asCommandGroup } from '@proto.ui/prototypes-base/command';
import { createBrutalistSearchGroup } from '../search-extensions';

export { default as commandRoot } from './root.proto';
export { default as commandInput } from './input.proto';
export { default as commandContent } from './content.proto';
export { default as commandItem } from './item.proto';
export const commandEmpty = commandEmptyProto as Prototype<
  Contracts.CommandEmptyProps,
  Contracts.CommandEmptyExposes
>;

export const commandGroup = createBrutalistSearchGroup('command', asCommandGroup);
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

export { default as commandDialogContent } from './dialog-content.proto';
export type {
  CommandDialogContentProps,
  CommandDialogContentExposes,
} from './dialog-content.proto';
