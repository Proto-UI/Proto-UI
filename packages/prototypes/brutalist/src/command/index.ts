import type { Prototype } from '@proto.ui/core';
import type * as Contracts from '@proto.ui/prototypes-base/command';
import commandEmptyProto from './empty.proto';
import {
  asCommandGroup,
  asCommandLabel,
  asCommandSeparator,
} from '@proto.ui/prototypes-base/command';
import { createBrutalistSearchGrouping } from '../search-extensions';

export { default as commandRoot } from './root.proto';
export { default as commandInput } from './input.proto';
export { default as commandContent } from './content.proto';
export { default as commandItem } from './item.proto';
export const commandEmpty = commandEmptyProto as Prototype<
  Contracts.CommandEmptyProps,
  Contracts.CommandEmptyExposes
>;

const grouping = createBrutalistSearchGrouping({
  slug: 'command',
  hooks: {
    group: asCommandGroup,
    label: asCommandLabel,
    separator: asCommandSeparator,
  },
});
export const commandGroup = grouping.group;
export const commandLabel = grouping.label;
export const commandSeparator = grouping.separator;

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
