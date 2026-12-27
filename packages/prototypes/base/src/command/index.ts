import type { AsHookCaller, Prototype } from '@proto.ui/core';
import type * as Contracts from '../search-primitives/types';
import commandEmptyProto from './empty.proto';
import commandGroupProto, { asCommandGroup as asCommandGroupProto } from './group.proto';
import commandLabelProto, { asCommandLabel as asCommandLabelProto } from './label.proto';
import commandSeparatorProto, {
  asCommandSeparator as asCommandSeparatorProto,
} from './separator.proto';
import { createSearchFamily } from '../search-primitives/family';
import {
  COMMAND_FAMILY,
  COMMAND_GROUP_FAMILY,
  COMMAND_CONTEXT,
} from '../search-primitives/identities';
const protocol = createSearchFamily('command', 'command', {
  family: COMMAND_FAMILY,
  groupScopeFamily: COMMAND_GROUP_FAMILY,
  context: COMMAND_CONTEXT,
});
export { COMMAND_FAMILY, COMMAND_GROUP_FAMILY };
export const commandRoot = protocol.root;
export const asCommandRoot = protocol.rootHook;
export const commandInput = protocol.input;
export const asCommandInput = protocol.inputHook;
export const commandContent = protocol.content;
export const asCommandContent = protocol.contentHook;
export const commandItem = protocol.item;
export const asCommandItem = protocol.itemHook;
export const commandEmpty = commandEmptyProto as Prototype<
  Contracts.SearchEmptyProps,
  Contracts.SearchEmptyExposes
>;
export { asCommandEmpty } from './empty.proto';
export const commandGroup = commandGroupProto as Prototype<
  Contracts.SearchGroupProps,
  Contracts.SearchGroupExposes
>;
export const asCommandGroup = asCommandGroupProto as unknown as AsHookCaller<
  Contracts.SearchGroupProps,
  Contracts.SearchGroupExposes,
  Contracts.SearchGroupAsHookContract
>;
export const commandLabel = commandLabelProto as Prototype<
  Contracts.SearchLabelProps,
  Contracts.SearchLabelExposes
>;
export const asCommandLabel = asCommandLabelProto as unknown as AsHookCaller<
  Contracts.SearchLabelProps,
  Contracts.SearchLabelExposes,
  Contracts.SearchLabelAsHookContract
>;
export const commandSeparator = commandSeparatorProto as Prototype<
  Contracts.SearchSeparatorProps,
  Contracts.SearchSeparatorExposes
>;
export const asCommandSeparator = asCommandSeparatorProto as unknown as AsHookCaller<
  Contracts.SearchSeparatorProps,
  Contracts.SearchSeparatorExposes,
  Contracts.SearchSeparatorAsHookContract
>;
export default commandRoot;
export type {
  CommandRootProps,
  CommandRootExposes,
  CommandRootAsHookContract,
  SearchInputProps as CommandInputProps,
  SearchInputExposes as CommandInputExposes,
  SearchInputAsHookContract as CommandInputAsHookContract,
  SearchContentProps as CommandContentProps,
  SearchContentExposes as CommandContentExposes,
  SearchContentAsHookContract as CommandContentAsHookContract,
  SearchItemProps as CommandItemProps,
  SearchItemExposes as CommandItemExposes,
  SearchItemAsHookContract as CommandItemAsHookContract,
  SearchEmptyProps as CommandEmptyProps,
  SearchEmptyExposes as CommandEmptyExposes,
  SearchEmptyAsHookContract as CommandEmptyAsHookContract,
  SearchGroupProps as CommandGroupProps,
  SearchGroupExposes as CommandGroupExposes,
  SearchGroupAsHookContract as CommandGroupAsHookContract,
  SearchLabelProps as CommandLabelProps,
  SearchLabelExposes as CommandLabelExposes,
  SearchLabelAsHookContract as CommandLabelAsHookContract,
  SearchSeparatorProps as CommandSeparatorProps,
  SearchSeparatorExposes as CommandSeparatorExposes,
  SearchSeparatorAsHookContract as CommandSeparatorAsHookContract,
} from '../search-primitives/types';
