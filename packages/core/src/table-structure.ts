import { firstAvailableColumn, occupyGrid, type GridInterval } from './table-grid.ts';
// One canonical passive Table projector. Ref is the actual semantic identity
// in legacy consumers, or a private logical part identity for bool-only validation.
export type TableHeaderKind = 'column' | 'row';
export type TableStructureDiagnosticCode =
  | 'multiple-captions'
  | 'missing-row'
  | 'empty-row'
  | 'missing-header-cell'
  | 'missing-cell'
  | 'invalid-span'
  | 'row-span-out-of-range'
  | 'column-range-out-of-range'
  | 'missing-row-parent'
  | 'role-mismatch'
  | 'missing-header-key'
  | 'duplicate-header-key'
  | 'missing-header-kind'
  | 'missing-cell-headers'
  | 'empty-header-reference'
  | 'duplicate-header-reference'
  | 'missing-header-target'
  | 'ambiguous-header-target'
  | 'unprojectable-header-target'
  | 'non-upstream-header-target';

export type TableStructureDiagnostic<Ref> = Readonly<{
  code: TableStructureDiagnosticCode;
  ref?: Ref;
  row?: number;
  headerKey?: string;
}>;

export type TableStructureCellSnapshot<Ref> = Readonly<{
  ref: Ref;
  kind: 'column-header' | 'row-header' | 'cell';
  row: number;
  column: number;
  rowSpan: number;
  columnSpan: number;
  columnHeaders: readonly Ref[];
  rowHeaders: readonly Ref[];
  orderedHeaders: readonly Ref[];
}>;

export type TableStructureRowSnapshot<Ref> = Readonly<{
  ref: Ref;
  index: number;
  cells: readonly TableStructureCellSnapshot<Ref>[];
}>;

export type TableStructureSnapshot<Ref> = Readonly<{
  root: Ref;
  caption: Ref | undefined;
  rowCount: number;
  columnCount: number;
  rows: readonly TableStructureRowSnapshot<Ref>[];
  valid: boolean;
  diagnostics: readonly TableStructureDiagnostic<Ref>[];
}>;

export type TableStructureCellInput<Ref> = Readonly<{
  ref: Ref;
  kind: 'headerCell' | 'cell';
  headerKey?: string;
  headerKind?: TableHeaderKind;
  headers: readonly string[];
  rowSpan?: number;
  columnSpan?: number;
}>;

export type TableStructureRowInput<Ref> = Readonly<{
  ref: Ref;
  cells: readonly TableStructureCellInput<Ref>[];
}>;

export type TableStructureInput<Ref> = Readonly<{
  root: Ref;
  captions: readonly Ref[];
  rows: readonly TableStructureRowInput<Ref>[];
  unmatchedCells?: readonly Ref[];
  roleMismatches?: readonly Ref[];
}>;

type Dimensions = Readonly<{ rowSpan: number; columnSpan: number }>;
type MutableCell<Ref> = {
  ref: Ref;
  kind: 'column-header' | 'row-header' | 'cell';
  row: number;
  column: number;
  rowSpan: number;
  columnSpan: number;
  columnHeaders: Ref[];
  rowHeaders: Ref[];
  orderedHeaders: Ref[];
};

export function projectTableStructure<Ref>(
  input: TableStructureInput<Ref>
): TableStructureSnapshot<Ref> {
  const diagnostics: TableStructureDiagnostic<Ref>[] = [];
  if (input.captions.length > 1) diagnostics.push({ code: 'multiple-captions' });
  if (input.rows.length === 0) diagnostics.push({ code: 'missing-row' });
  for (const ref of input.unmatchedCells ?? []) {
    diagnostics.push({ code: 'missing-row-parent', ref });
  }
  for (const ref of input.roleMismatches ?? []) {
    diagnostics.push({ code: 'role-mismatch', ref });
  }

  let headerCellCount = 0;
  let cellCount = 0;
  for (let row = 0; row < input.rows.length; row++) {
    const rowInput = input.rows[row]!;
    if (rowInput.cells.length === 0)
      diagnostics.push({ code: 'empty-row', ref: rowInput.ref, row });
    for (const cell of rowInput.cells) {
      if (cell.kind === 'headerCell') {
        headerCellCount++;
        if (!cell.headerKey) diagnostics.push({ code: 'missing-header-key', ref: cell.ref, row });
        if (cell.headerKind !== 'column' && cell.headerKind !== 'row') {
          diagnostics.push({ code: 'missing-header-kind', ref: cell.ref, row });
        }
      } else cellCount++;
    }
  }
  if (headerCellCount === 0) diagnostics.push({ code: 'missing-header-cell' });
  if (cellCount === 0) diagnostics.push({ code: 'missing-cell' });

  const dimensions = new Map<TableStructureCellInput<Ref>, Dimensions | null>();
  for (const row of input.rows) {
    for (const cell of row.cells) {
      const rowSpan = cell.rowSpan ?? 1;
      const columnSpan = cell.columnSpan ?? 1;
      if (
        !Number.isSafeInteger(rowSpan) ||
        rowSpan <= 0 ||
        !Number.isSafeInteger(columnSpan) ||
        columnSpan <= 0
      ) {
        diagnostics.push({ code: 'invalid-span', ref: cell.ref });
        dimensions.set(cell, null);
      } else dimensions.set(cell, { rowSpan, columnSpan });
    }
  }

  const occupied = new Map<number, GridInterval[]>();
  const placed = new Map<TableStructureCellInput<Ref>, MutableCell<Ref>>();
  const rows: { ref: Ref; index: number; cells: MutableCell<Ref>[] }[] = [];
  let columnCount = 0;
  for (let row = 0; row < input.rows.length; row++) {
    const rowInput = input.rows[row]!;
    const cells: MutableCell<Ref>[] = [];
    let cursor = 0;
    for (const inputCell of rowInput.cells) {
      const size = dimensions.get(inputCell);
      if (!size) continue;
      if (row + size.rowSpan > input.rows.length) {
        diagnostics.push({ code: 'row-span-out-of-range', ref: inputCell.ref, row });
        continue;
      }
      const column = firstAvailableColumn(occupied, row, cursor, size.rowSpan, size.columnSpan);
      if (column === null) {
        diagnostics.push({ code: 'column-range-out-of-range', ref: inputCell.ref, row });
        continue;
      }
      occupyGrid(occupied, row, column, size.rowSpan, size.columnSpan);
      cursor = column + size.columnSpan;
      columnCount = Math.max(columnCount, cursor);
      const cell: MutableCell<Ref> = {
        ref: inputCell.ref,
        kind:
          inputCell.kind === 'cell'
            ? 'cell'
            : inputCell.headerKind === 'row'
              ? 'row-header'
              : 'column-header',
        row,
        column,
        rowSpan: size.rowSpan,
        columnSpan: size.columnSpan,
        columnHeaders: [],
        rowHeaders: [],
        orderedHeaders: [],
      };
      cells.push(cell);
      placed.set(inputCell, cell);
    }
    rows.push({ ref: rowInput.ref, index: row, cells });
  }

  const headersByKey = new Map<string, TableStructureCellInput<Ref>[]>();
  for (const row of input.rows) {
    for (const cell of row.cells) {
      if (cell.kind !== 'headerCell' || !cell.headerKey) continue;
      const matches = headersByKey.get(cell.headerKey);
      if (matches) matches.push(cell);
      else headersByKey.set(cell.headerKey, [cell]);
    }
  }
  for (const [headerKey, matches] of headersByKey) {
    if (matches.length > 1)
      diagnostics.push({ code: 'duplicate-header-key', ref: matches[0]!.ref, headerKey });
  }

  for (let row = 0; row < input.rows.length; row++) {
    for (const inputCell of input.rows[row]!.cells) {
      if (inputCell.kind === 'cell' && inputCell.headers.length === 0) {
        diagnostics.push({ code: 'missing-cell-headers', ref: inputCell.ref, row });
      }
      const source = placed.get(inputCell);
      const seen = new Set<string>();
      for (const headerKey of inputCell.headers) {
        if (!headerKey) {
          diagnostics.push({ code: 'empty-header-reference', ref: inputCell.ref, row });
          continue;
        }
        if (seen.has(headerKey)) {
          diagnostics.push({
            code: 'duplicate-header-reference',
            ref: inputCell.ref,
            row,
            headerKey,
          });
          continue;
        }
        seen.add(headerKey);
        const matches = headersByKey.get(headerKey);
        if (!matches) {
          diagnostics.push({ code: 'missing-header-target', ref: inputCell.ref, row, headerKey });
          continue;
        }
        if (matches.length !== 1) {
          diagnostics.push({ code: 'ambiguous-header-target', ref: inputCell.ref, row, headerKey });
          continue;
        }
        const targetInput = matches[0]!;
        const target = placed.get(targetInput);
        if (!target) {
          diagnostics.push({
            code: 'unprojectable-header-target',
            ref: inputCell.ref,
            row,
            headerKey,
          });
          continue;
        }
        if (
          inputCell.kind === 'headerCell' &&
          source &&
          (target.row > source.row || (target.row === source.row && target.column >= source.column))
        ) {
          diagnostics.push({
            code: 'non-upstream-header-target',
            ref: inputCell.ref,
            row,
            headerKey,
          });
          continue;
        }
        if (!source) continue;
        source.orderedHeaders.push(targetInput.ref);
        if (targetInput.headerKind === 'row') source.rowHeaders.push(targetInput.ref);
        else source.columnHeaders.push(targetInput.ref);
      }
    }
  }

  return freezeSnapshot({
    root: input.root,
    caption: input.captions.length === 1 ? input.captions[0] : undefined,
    rowCount: input.rows.length,
    columnCount,
    rows,
    valid: diagnostics.length === 0,
    diagnostics,
  });
}

function freezeSnapshot<Ref>(snapshot: {
  root: Ref;
  caption: Ref | undefined;
  rowCount: number;
  columnCount: number;
  rows: { ref: Ref; index: number; cells: MutableCell<Ref>[] }[];
  valid: boolean;
  diagnostics: TableStructureDiagnostic<Ref>[];
}): TableStructureSnapshot<Ref> {
  return Object.freeze({
    ...snapshot,
    rows: Object.freeze(
      snapshot.rows.map((row) =>
        Object.freeze({
          ...row,
          cells: Object.freeze(
            row.cells.map((cell) =>
              Object.freeze({
                ...cell,
                columnHeaders: Object.freeze([...cell.columnHeaders]),
                rowHeaders: Object.freeze([...cell.rowHeaders]),
                orderedHeaders: Object.freeze([...cell.orderedHeaders]),
              })
            )
          ),
        })
      )
    ),
    diagnostics: Object.freeze(
      snapshot.diagnostics.map((diagnostic) => Object.freeze({ ...diagnostic }))
    ),
  });
}

/** Runtime ingress uses actual logical owning rows, not an authored identifier. */
export function tableValidityFromParts<Ref>(input: {
  root: Ref;
  captions: readonly Ref[];
  rows: readonly Ref[];
  cells: readonly {
    ref: Ref;
    row: Ref | null;
    kind: 'headerCell' | 'cell';
    headerKey?: unknown;
    headerKind?: unknown;
    headers: unknown;
    rowSpan: unknown;
    columnSpan: unknown;
  }[];
}): boolean {
  const rows = input.rows.map((ref) => ({ ref, cells: [] as TableStructureCellInput<Ref>[] }));
  const byRow = new Map(rows.map((row) => [row.ref, row]));
  const unmatched: Ref[] = [];
  for (const cell of input.cells) {
    const owner = cell.row === null ? undefined : byRow.get(cell.row);
    if (!owner) {
      unmatched.push(cell.ref);
      continue;
    }
    // Typed state carrier admission; structural header/span rules remain solely
    // in projectTableStructure below.
    if (!Array.isArray(cell.headers) || ![...cell.headers].every((key) => typeof key === 'string'))
      return false;
    owner.cells.push({
      ref: cell.ref,
      kind: cell.kind,
      headerKey: typeof cell.headerKey === 'string' ? cell.headerKey : undefined,
      headerKind:
        cell.headerKind === 'column' || cell.headerKind === 'row' ? cell.headerKind : undefined,
      headers: cell.headers,
      rowSpan: typeof cell.rowSpan === 'number' ? cell.rowSpan : NaN,
      columnSpan: typeof cell.columnSpan === 'number' ? cell.columnSpan : NaN,
    });
  }
  return projectTableStructure({
    root: input.root,
    captions: input.captions,
    rows,
    unmatchedCells: unmatched,
  }).valid;
}
