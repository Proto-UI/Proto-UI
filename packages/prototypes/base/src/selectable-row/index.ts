import type { Prototype } from '@proto.ui/core';
import selectableRowProto, { asSelectableRow } from './root.proto';
import type { SelectableRowExposes, SelectableRowProps } from './types';

const selectableRow: Prototype<SelectableRowProps, SelectableRowExposes> =
  selectableRowProto as Prototype<SelectableRowProps, SelectableRowExposes>;

export { asSelectableRow, selectableRow };
export default selectableRow;
export type { SelectableRowHookResult } from './root.proto';
export type {
  SelectableRowProps,
  SelectableRowExposes,
  SelectableRowAsHookContract,
} from './types';
