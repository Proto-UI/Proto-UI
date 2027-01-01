import type { Prototype } from '@proto.ui/core';
import type {
  CheckboxGroupItemExposes,
  CheckboxGroupRootExposes,
} from '@proto.ui/prototypes-base/checkbox-group';
import type { ShadcnCheckboxGroupItemProps, ShadcnCheckboxGroupRootProps } from './types';
import all from './all.proto';
import item from './item.proto';
import root from './root.proto';

export const checkboxGroupRoot = root as Prototype<
  ShadcnCheckboxGroupRootProps,
  CheckboxGroupRootExposes
>;
type Row = Prototype<ShadcnCheckboxGroupItemProps, CheckboxGroupItemExposes>;
export const checkboxGroupItem: Row = item as Row;
export const checkboxGroupAll: Row = all as Row;
export type * from '@proto.ui/prototypes-base/checkbox-group';
export type {
  ShadcnCheckboxGroupOrientation,
  ShadcnCheckboxGroupRootProps,
  ShadcnCheckboxGroupItemProps,
} from './types';
