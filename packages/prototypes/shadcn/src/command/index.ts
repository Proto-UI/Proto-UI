import type { Prototype } from '@proto.ui/core';
import type * as Contracts from './types';
import commandEmptyProto from './empty.proto';
import commandGroupProto from './group.proto';
import commandLabelProto from './label.proto';
import commandSeparatorProto from './separator.proto';
import commandDialogContentProto from './dialog-content.proto';
import commandDialogMaskProto from './dialog-mask.proto';
import type { DialogMaskExposes } from '@proto.ui/prototypes-base/dialog';
import type {
  CommandDialogContentExposes,
  CommandDialogContentProps,
  CommandDialogMaskProps,
} from './types';
import {
  type ShadcnSearchGroupProps,
  type ShadcnSearchLabelProps,
  type ShadcnSearchSeparatorProps,
} from '../search-extensions';

export { default as commandRoot } from './root.proto';
export { default as commandInput } from './input.proto';
export { default as commandContent } from './content.proto';
export { default as commandItem } from './item.proto';
export const commandEmpty = commandEmptyProto as Prototype<
  Contracts.CommandEmptyProps,
  Contracts.CommandEmptyExposes
>;

export const commandGroup = commandGroupProto as Prototype<
  ShadcnSearchGroupProps,
  import('@proto.ui/prototypes-base/command').CommandGroupExposes
>;
export const commandLabel = commandLabelProto as Prototype<
  ShadcnSearchLabelProps,
  import('@proto.ui/prototypes-base/command').CommandLabelExposes
>;
export const commandSeparator = commandSeparatorProto as Prototype<
  ShadcnSearchSeparatorProps,
  import('@proto.ui/prototypes-base/command').CommandSeparatorExposes
>;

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

export const commandDialogContent: Prototype<
  CommandDialogContentProps,
  CommandDialogContentExposes
> = commandDialogContentProto as unknown as Prototype<
  CommandDialogContentProps,
  CommandDialogContentExposes
>;
export const commandDialogMask: Prototype<CommandDialogMaskProps, DialogMaskExposes> =
  commandDialogMaskProto as unknown as Prototype<CommandDialogMaskProps, DialogMaskExposes>;
export type {
  CommandDialogContentProps,
  CommandDialogContentExposes,
  CommandDialogMaskProps,
} from './types';
