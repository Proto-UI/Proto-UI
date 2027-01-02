import type {
  A11ySemanticObjectRef,
  ModuleInstance,
  ModulePort,
  OwnedStateHandle,
} from '@proto.ui/core';

export type TablePartRole = 'root' | 'caption' | 'row' | 'headerCell' | 'cell';
export type TableHeaderKind = 'column' | 'row';

export type TablePartConfig = Readonly<{
  headerKey?: string;
  headerKind?: TableHeaderKind;
  headers?: readonly string[];
  rowSpan?: number;
  columnSpan?: number;
}>;

import type {
  TableStructureDiagnosticCode as DiagnosticCode,
  TableStructureDiagnostic as Diagnostic,
  TableStructureCellSnapshot as CellSnapshot,
  TableStructureRowSnapshot as RowSnapshot,
  TableStructureSnapshot as StructureSnapshot,
} from '@proto.ui/core/internal';
export type TableStructureDiagnosticCode = DiagnosticCode;
export type TableStructureDiagnostic = Diagnostic<A11ySemanticObjectRef>;
export type TableStructureCellSnapshot = CellSnapshot<A11ySemanticObjectRef>;
export type TableStructureRowSnapshot = RowSnapshot<A11ySemanticObjectRef>;
export type TableStructureSnapshot = StructureSnapshot<A11ySemanticObjectRef>;

export type TableStructureStateHandles = Readonly<{
  a11yRole: OwnedStateHandle<string>;
  rowCount: OwnedStateHandle<number>;
  columnCount: OwnedStateHandle<number>;
  row: OwnedStateHandle<number>;
  column: OwnedStateHandle<number>;
  rowSpan: OwnedStateHandle<number>;
  columnSpan: OwnedStateHandle<number>;
}>;

export type TableStructureHandle = Readonly<{
  role: TablePartRole;
  states: TableStructureStateHandles;
  configure(patch: TablePartConfig): void;
  getObjectRef(): A11ySemanticObjectRef;
  getSnapshot(): TableStructureSnapshot | null;
}>;

export type TableStructureFacade = {
  declare(role: TablePartRole): TableStructureHandle;
};

export type TableStructurePort = ModulePort & {
  getSnapshot(): TableStructureSnapshot | null;
};

export type TableStructureModule = ModuleInstance<TableStructureFacade> & {
  name: 'table-structure';
  scope: 'instance';
  port: TableStructurePort;
};
