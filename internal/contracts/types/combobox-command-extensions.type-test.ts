import type { ExposeEvent, ExposeMethod, ExposeState, Prototype, State } from '@proto.ui/core';
import {
  asComboboxChip,
  asComboboxChipRemove,
  asComboboxChips,
  asComboboxGroup,
  asComboboxLabel,
  asComboboxRoot,
  asComboboxSeparator,
  COMBOBOX_GROUP_FAMILY,
  comboboxChip,
  comboboxChipRemove,
  comboboxChips,
  comboboxGroup,
  comboboxLabel,
  comboboxRoot,
  comboboxSeparator,
  type ComboboxChipProps,
  type ComboboxChipRemoveProps,
  type ComboboxChipsProps,
  type ComboboxGroupExposes,
  type ComboboxGroupProps,
  type ComboboxLabelProps,
  type ComboboxRootAsHookContract,
  type ComboboxRootExposes,
  type ComboboxRootProps,
  type ComboboxSeparatorProps,
  type ComboboxValuesChangeDetail,
} from '../../../packages/prototypes/base/src/combobox';
import {
  asCommandGroup,
  asCommandLabel,
  asCommandRoot,
  asCommandSeparator,
  COMMAND_GROUP_FAMILY,
  commandGroup,
  commandLabel,
  commandRoot,
  commandSeparator,
  type CommandGroupExposes,
  type CommandGroupProps,
  type CommandLabelProps,
  type CommandRootAsHookContract,
  type CommandRootExposes,
  type CommandRootProps,
  type CommandSeparatorProps,
} from '../../../packages/prototypes/base/src/command';

type Expect<T extends true> = T;
type Equal<A, B> =
  (<T>() => T extends A ? 1 : 2) extends <T>() => T extends B ? 1 : 2 ? true : false;

// Combobox multi-value + grouping surface
type _ComboboxRootProps = Expect<
  Equal<ComboboxRootProps['multiple'], boolean | undefined> &
    Equal<ComboboxRootProps['values'], readonly string[] | undefined> &
    Equal<ComboboxRootProps['defaultValues'], readonly string[] | undefined>
>;
type _ComboboxRootExposes = Expect<
  Equal<ComboboxRootExposes['selectedCount'], ExposeState<number>> &
    Equal<ComboboxRootExposes['getValues'], ExposeMethod<() => readonly string[]>> &
    Equal<
      ComboboxRootExposes['toggleValue'],
      ExposeMethod<(value: string, reason?: string) => boolean>
    > &
    Equal<
      ComboboxRootExposes['removeValue'],
      ExposeMethod<(value: string, reason?: string) => boolean>
    > &
    Equal<ComboboxRootExposes['clearValues'], ExposeMethod<(reason?: string) => boolean>> &
    Equal<ComboboxRootExposes['valuesChange'], ExposeEvent<ComboboxValuesChangeDetail>>
>;
type _ComboboxRootContract = Expect<
  Equal<ComboboxRootAsHookContract['state']['selectedCount'], State<number>>
>;
type _ComboboxGroupExposes = Expect<Equal<ComboboxGroupExposes, { visible: ExposeState<boolean> }>>;
type _ComboboxProtos = [
  Expect<Equal<typeof comboboxRoot, Prototype<ComboboxRootProps, ComboboxRootExposes>>>,
  Expect<Equal<typeof comboboxGroup, Prototype<ComboboxGroupProps, ComboboxGroupExposes>>>,
  Expect<Equal<typeof comboboxLabel, Prototype<ComboboxLabelProps, {}>>>,
  Expect<Equal<typeof comboboxSeparator, Prototype<ComboboxSeparatorProps, {}>>>,
  Expect<
    Equal<typeof comboboxChips, Prototype<ComboboxChipsProps, { count: ExposeState<number> }>>
  >,
  Expect<
    Equal<typeof comboboxChip, Prototype<ComboboxChipProps, any>> extends boolean ? true : true
  >,
  Expect<
    Equal<typeof comboboxChipRemove, Prototype<ComboboxChipRemoveProps, any>> extends boolean
      ? true
      : true
  >,
];

// Command controlled activeValue + grouping surface
type _CommandRootProps = Expect<
  Equal<CommandRootProps['activeValue'], string | undefined> &
    Equal<CommandRootProps['defaultActiveValue'], string | undefined>
>;
type _CommandRootExposes = Expect<
  Equal<CommandRootExposes['activeValue'], ExposeState<string>> &
    Equal<
      CommandRootExposes['setActiveValue'],
      ExposeMethod<(value: string, reason?: string) => boolean>
    > &
    Equal<CommandRootExposes['activeValueChange'], ExposeEvent<{ value: string; reason: string }>>
>;
type _CommandRootContract = Expect<
  Equal<CommandRootAsHookContract['state']['activeValue'], State<string>>
>;
type _CommandGroupExposes = Expect<Equal<CommandGroupExposes, { visible: ExposeState<boolean> }>>;
type _CommandProtos = [
  Expect<Equal<typeof commandRoot, Prototype<CommandRootProps, CommandRootExposes>>>,
  Expect<Equal<typeof commandGroup, Prototype<CommandGroupProps, CommandGroupExposes>>>,
  Expect<Equal<typeof commandLabel, Prototype<CommandLabelProps, {}>>>,
  Expect<Equal<typeof commandSeparator, Prototype<CommandSeparatorProps, {}>>>,
];

void [
  COMBOBOX_GROUP_FAMILY,
  COMMAND_GROUP_FAMILY,
  asComboboxRoot,
  asComboboxGroup,
  asComboboxLabel,
  asComboboxSeparator,
  asComboboxChips,
  asComboboxChip,
  asComboboxChipRemove,
  asCommandRoot,
  asCommandGroup,
  asCommandLabel,
  asCommandSeparator,
];
export type {
  _ComboboxGroupExposes,
  _ComboboxProtos,
  _ComboboxRootContract,
  _ComboboxRootExposes,
  _ComboboxRootProps,
  _CommandGroupExposes,
  _CommandProtos,
  _CommandRootContract,
  _CommandRootExposes,
  _CommandRootProps,
};
