import type { A11ySemanticObjectRef } from '@proto.ui/core';
import {
  projectTableStructure as project,
  type TableStructureCellInput as CellInput,
  type TableStructureRowInput as RowInput,
  type TableStructureInput as Input,
} from '@proto.ui/core/internal';
import type { TableStructureSnapshot } from './types';
export type TableStructureCellInput = CellInput<A11ySemanticObjectRef>;
export type TableStructureRowInput = RowInput<A11ySemanticObjectRef>;
export type TableStructureInput = Input<A11ySemanticObjectRef>;
export function projectTableStructure(input: TableStructureInput): TableStructureSnapshot {
  return project(input);
}
