import { createSearchFamily } from '../search-primitives/family';
const protocol = createSearchFamily('command', 'command');
export const COMMAND_FAMILY = protocol.family;
export const COMMAND_GROUP_FAMILY = protocol.groupScopeFamily;
export const commandRoot = protocol.root;
export const asCommandRoot = protocol.rootHook;
export const commandInput = protocol.input;
export const asCommandInput = protocol.inputHook;
export const commandContent = protocol.content;
export const asCommandContent = protocol.contentHook;
export const commandItem = protocol.item;
export const asCommandItem = protocol.itemHook;
export const commandEmpty = protocol.empty;
export const asCommandEmpty = protocol.emptyHook;
export const commandGroup = protocol.group;
export const asCommandGroup = protocol.groupHook;
export const commandLabel = protocol.label;
export const asCommandLabel = protocol.labelHook;
export const commandSeparator = protocol.separator;
export const asCommandSeparator = protocol.separatorHook;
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
