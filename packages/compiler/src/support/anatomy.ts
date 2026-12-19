import type { TableCoordinates } from '@proto.ui/core/authoring';
import {
  computeTableCellCoordinates,
  matchOrderedPrefix,
  stepOrderedIndex,
} from '@proto.ui/core/internal';
import {
  PartDomain,
  PartParticipant as BasePartParticipant,
  type Lease,
} from '@proto.ui/module-anatomy/web';
import { DisposedInstanceError } from './actions.ts';

export { PartDomain };

export class PartParticipant<Roles, K extends keyof Roles> extends BasePartParticipant<Roles, K> {
  constructor(role: K, root: boolean) {
    super(role, root, () => new DisposedInstanceError());
  }
}

export function readPartId<T>(lease: Lease<T>): string {
  lease();
  return lease.id;
}

export function indexOfPartId<T>(parts: readonly Lease<T>[], targetId: string): number {
  for (let i = 0; i < parts.length; i++) {
    if (readPartId(parts[i]!) === targetId) return i;
  }
  return -1;
}

export function stepOrderedParts<T>(
  parts: readonly Lease<T>[],
  fromIndex: number,
  delta: number,
  wrap = false
): number {
  return stepOrderedIndex(parts.length, fromIndex, delta, wrap);
}

export function matchOrderedPartsPrefix<T>(
  parts: readonly Lease<T>[],
  readLabel: (surface: T) => string,
  query: string,
  fromIndex = 0
): number {
  return matchOrderedPrefix(parts.length, (i) => readLabel(parts[i]!()), query, fromIndex);
}

export function computeTableCell<Row, Cell>(
  rows: readonly Lease<Row>[],
  cells: readonly Lease<Cell>[],
  readRowId: (cell: Cell) => string,
  readRowSpan: ((cell: Cell) => number) | undefined,
  readColumnSpan: ((cell: Cell) => number) | undefined,
  cellIndex: number
): TableCoordinates {
  const rowInputs = rows.map((row) => ({ id: readPartId(row) }));
  const cellInputs = cells.map((cell) => {
    const surface = cell();
    return {
      rowId: readRowId(surface),
      rowSpan: readRowSpan ? readRowSpan(surface) : 1,
      columnSpan: readColumnSpan ? readColumnSpan(surface) : 1,
    };
  });
  return computeTableCellCoordinates(rowInputs, cellInputs, cellIndex);
}
