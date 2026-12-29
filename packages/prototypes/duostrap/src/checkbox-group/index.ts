import type { Prototype } from '@proto.ui/core';
import type {
  CheckboxGroupItemExposes,
  CheckboxGroupItemProps,
} from '@proto.ui/prototypes-base/checkbox-group';
import all from './all.proto';
import item from './item.proto';

export { default as checkboxGroupRoot } from './root.proto';
type Row = Prototype<CheckboxGroupItemProps, CheckboxGroupItemExposes>;
export const checkboxGroupItem: Row = item as Row;
export const checkboxGroupAll: Row = all as Row;
export type * from '@proto.ui/prototypes-base/checkbox-group';
