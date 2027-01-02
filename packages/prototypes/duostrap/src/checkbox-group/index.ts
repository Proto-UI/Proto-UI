import type { Prototype } from '@proto.ui/core';
import type {
  CheckboxGroupRootProps,
  CheckboxGroupRootExposes,
  CheckboxGroupItemExposes,
  CheckboxGroupItemProps,
} from '@proto.ui/prototypes-base/checkbox-group';
import all from './all.proto';
import item from './item.proto';

import root from './root.proto';

type RootProps = CheckboxGroupRootProps & { orientation?: 'vertical' | 'horizontal' };
export const checkboxGroupRoot = root as Prototype<RootProps, CheckboxGroupRootExposes>;
type Row = Prototype<CheckboxGroupItemProps, CheckboxGroupItemExposes>;
export const checkboxGroupItem: Row = item as Row;
export const checkboxGroupAll: Row = all as Row;
export type * from '@proto.ui/prototypes-base/checkbox-group';
