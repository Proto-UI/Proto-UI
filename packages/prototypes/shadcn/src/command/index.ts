import type { Prototype } from '@proto.ui/core';
import type * as Contracts from './types';
import commandEmptyProto from './empty.proto';
import {
  asCommandGroup,
  asCommandLabel,
  asCommandSeparator,
} from '@proto.ui/prototypes-base/command';
import { createShadcnSearchGrouping } from '../search-extensions';

export { default as commandRoot } from './root.proto';
export { default as commandInput } from './input.proto';
export { default as commandContent } from './content.proto';
export { default as commandItem } from './item.proto';
export const commandEmpty = commandEmptyProto as Prototype<
  Contracts.CommandEmptyProps,
  Contracts.CommandEmptyExposes
>;

const grouping = createShadcnSearchGrouping({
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
export { COMMAND_PROJECTED_STYLES } from './visual';
export type * from './types';
export type {
  CommandGroupExposes,
  CommandLabelExposes,
  CommandSeparatorExposes,
} from '@proto.ui/prototypes-base/command';
export type {
  ShadcnSearchGroupProps as CommandGroupProps,
  ShadcnSearchLabelProps as CommandLabelProps,
  ShadcnSearchSeparatorProps as CommandSeparatorProps,
} from '../search-extensions';
export { commandInputWrapper } from './input-wrapper.proto';

export { default as commandDialogContent } from './dialog-content.proto';
export type {
  CommandDialogContentProps,
  CommandDialogContentExposes,
} from './dialog-content.proto';

export { default as commandDialogMask } from './dialog-mask.proto';
export type { CommandDialogMaskProps } from './dialog-mask.proto';
