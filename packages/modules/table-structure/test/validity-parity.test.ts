import { it, expect } from 'vitest';
import { createA11ySemanticObjectRef } from '@proto.ui/core';
import { tableValidityFromParts } from '@proto.ui/core/internal';
import { projectTableStructure } from '../src/projection';
import type { TableStructureDiagnosticCode, TableHeaderKind } from '../src/types';
const ref = () => createA11ySemanticObjectRef();
type Ref = ReturnType<typeof ref>;
type Cell = {
  ref: Ref;
  kind: 'headerCell' | 'cell';
  headerKey?: string;
  headerKind?: TableHeaderKind;
  headers: string[];
  rowSpan: number;
  columnSpan: number;
};
type Fixture = {
  root: Ref;
  captions: Ref[];
  rows: { ref: Ref; cells: Cell[] }[];
  unmatchedCells: Ref[];
  roleMismatches: Ref[];
};
function fixture(): Fixture {
  return {
    root: ref(),
    captions: [ref()],
    rows: [
      {
        ref: ref(),
        cells: [
          {
            ref: ref(),
            kind: 'headerCell',
            headerKey: 'a',
            headerKind: 'column',
            headers: [],
            rowSpan: 1,
            columnSpan: 1,
          },
          {
            ref: ref(),
            kind: 'headerCell',
            headerKey: 'b',
            headerKind: 'column',
            headers: ['a'],
            rowSpan: 1,
            columnSpan: 1,
          },
        ],
      },
      {
        ref: ref(),
        cells: [
          {
            ref: ref(),
            kind: 'headerCell',
            headerKey: 'r',
            headerKind: 'row',
            headers: [],
            rowSpan: 1,
            columnSpan: 1,
          },
          { ref: ref(), kind: 'cell', headers: ['r', 'b', 'a'], rowSpan: 1, columnSpan: 1 },
        ],
      },
    ],
    unmatchedCells: [],
    roleMismatches: [],
  };
}
const cases: [TableStructureDiagnosticCode, (f: Fixture) => void][] = [
  ['multiple-captions', (f) => f.captions.push(ref())],
  ['missing-row', (f) => (f.rows = [])],
  ['empty-row', (f) => f.rows.push({ ref: ref(), cells: [] })],
  ['missing-header-cell', (f) => (f.rows = [{ ref: ref(), cells: [f.rows[1]!.cells[1]!] }])],
  ['missing-cell', (f) => f.rows[1]!.cells.pop()],
  ['invalid-span', (f) => (f.rows[0]!.cells[0]!.rowSpan = 0)],
  ['row-span-out-of-range', (f) => (f.rows[0]!.cells[0]!.rowSpan = 3)],
  ['column-range-out-of-range', (f) => (f.rows[0]!.cells[0]!.columnSpan = Number.MAX_SAFE_INTEGER)],
  ['missing-row-parent', (f) => f.unmatchedCells.push(ref())],
  ['role-mismatch', (f) => f.roleMismatches.push(ref())],
  ['missing-header-key', (f) => (f.rows[0]!.cells[0]!.headerKey = '')],
  ['duplicate-header-key', (f) => (f.rows[0]!.cells[1]!.headerKey = 'a')],
  ['missing-header-kind', (f) => (f.rows[0]!.cells[0]!.headerKind = undefined)],
  ['missing-cell-headers', (f) => (f.rows[1]!.cells[1]!.headers = [])],
  ['empty-header-reference', (f) => (f.rows[1]!.cells[1]!.headers = [''])],
  ['duplicate-header-reference', (f) => (f.rows[1]!.cells[1]!.headers = ['a', 'a'])],
  ['missing-header-target', (f) => (f.rows[1]!.cells[1]!.headers = ['not-present'])],
  [
    'ambiguous-header-target',
    (f) => {
      f.rows[0]!.cells[1]!.headerKey = 'a';
      f.rows[1]!.cells[1]!.headers = ['a'];
    },
  ],
  ['unprojectable-header-target', (f) => (f.rows[0]!.cells[0]!.rowSpan = 0)],
  ['non-upstream-header-target', (f) => (f.rows[0]!.cells[0]!.headers = ['b'])],
];
function validity(f: Fixture) {
  return tableValidityFromParts({
    root: f.root,
    captions: f.captions,
    rows: f.rows.map((r) => r.ref),
    cells: [
      ...f.rows.flatMap((row) => row.cells.map((cell) => ({ ...cell, row: row.ref }))),
      ...f.unmatchedCells.map((ref) => ({
        ref,
        row: null,
        kind: 'cell' as const,
        headers: [],
        rowSpan: 1,
        columnSpan: 1,
      })),
    ],
  });
}
it.each(cases)('retains legacy %s and canonical whole-domain validity', (code, mutate) => {
  const f = fixture();
  mutate(f);
  const snap = projectTableStructure(f);
  expect(snap.valid).toBe(false);
  expect(snap.diagnostics.map((d) => d.code)).toContain(code);
  // In typed authoring, one anatomy claim supplies the role, not a second
  // independent module role that could mismatch it.
  if (code !== 'role-mismatch') expect(validity(f)).toBe(false);
});
it('retains actual opaque identity, input order and validity for the canonical valid graph', () => {
  const f = fixture(),
    snap = projectTableStructure(f);
  expect(validity(f)).toBe(true);
  expect(snap.valid).toBe(true);
  expect(snap.root).toBe(f.root);
  expect(snap.caption).toBe(f.captions[0]);
  const ordered = snap.rows[1]!.cells[1]!.orderedHeaders;
  [f.rows[1]!.cells[0]!.ref, f.rows[0]!.cells[1]!.ref, f.rows[0]!.cells[0]!.ref].forEach((r, i) =>
    expect(ordered[i]).toBe(r)
  );
  expect(Object.isFrozen(snap)).toBe(true);
  expect(Object.isFrozen(ordered)).toBe(true);
  f.rows[0]!.cells[0]!.headers = ['a'];
  expect(validity(f)).toBe(false);
});
