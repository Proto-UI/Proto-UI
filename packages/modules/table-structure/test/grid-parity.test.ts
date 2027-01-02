import { describe, expect, it } from 'vitest';
import { createA11ySemanticObjectRef } from '@proto.ui/core';
import { computeTableCellCoordinates } from '@proto.ui/core/internal';
import { projectTableStructure, type TableStructureInput } from '../src/projection';

type Span = readonly [rowSpan: number, columnSpan: number];

function fixture(spans: readonly (readonly Span[])[]) {
  const rows = spans.map((cells, row) => ({
    ref: createA11ySemanticObjectRef(),
    cells: cells.map(([rowSpan, columnSpan], column) => {
      const header = row === 0 && column === 0;
      return {
        ref: createA11ySemanticObjectRef(),
        kind: header ? ('headerCell' as const) : ('cell' as const),
        ...(header ? { headerKey: 'header', headerKind: 'column' as const } : {}),
        headers: header ? [] : ['header'],
        rowSpan,
        columnSpan,
      };
    }),
  }));
  const input: TableStructureInput = {
    root: createA11ySemanticObjectRef(),
    captions: [],
    rows,
  };
  const orderedRows = rows.map((_row, index) => ({ id: String(index) }));
  const cells = rows.flatMap((row, index) =>
    row.cells.map((cell) => ({ rowId: String(index), ...cell }))
  );
  const snapshot = projectTableStructure(input);
  return {
    snapshot,
    cells,
    coordinates: (index: number) => computeTableCellCoordinates(orderedRows, cells, index),
  };
}

describe('legacy structure and native table coordinates share span placement', () => {
  const valid: readonly (readonly (readonly Span[])[])[] = [
    [
      [
        [1, 2],
        [1, 1],
      ],
      [
        [1, 1],
        [1, 2],
      ],
    ],
    [
      [
        [3, 2],
        [1, 1],
      ],
      [
        [2, 1],
        [1, 3],
      ],
      [[1, 1]],
    ],
    [
      [
        [1, 1],
        [2, 2],
        [1, 3],
      ],
      [
        [2, 1],
        [1, 2],
      ],
      [
        [1, 2],
        [1, 1],
      ],
    ],
    [
      [
        [1, 1_000_000_000],
        [1, 1],
      ],
    ],
    [
      [
        [2, 2],
        [2, 3],
        [1, 1],
      ],
      [
        [1, 1],
        [1, 2],
      ],
    ],
  ];
  it.each(valid.map((spans, index) => ({ spans, index })))('valid grid $index', ({ spans }) => {
    const { snapshot, cells, coordinates } = fixture(spans);
    expect(snapshot.valid).toBe(true);
    const placed = snapshot.rows.flatMap((row) => row.cells);
    expect(placed).toHaveLength(cells.length);
    for (const [index, cell] of placed.entries()) {
      expect(cell.ref).toBe(cells[index]!.ref);
      expect(coordinates(index)).toEqual({
        valid: true,
        rowCount: snapshot.rowCount,
        columnCount: snapshot.columnCount,
        rowIndex: cell.row + 1,
        columnIndex: cell.column + 1,
        rowSpan: cell.rowSpan,
        columnSpan: cell.columnSpan,
      });
    }
  });

  const invalid: ReadonlyArray<{ spans: readonly (readonly Span[])[]; diagnostic: string }> = [
    {
      spans: [
        [
          [2, 1],
          [1, 1],
        ],
      ],
      diagnostic: 'row-span-out-of-range',
    },
    {
      spans: [
        [
          [1, 1],
          [0, 1],
        ],
      ],
      diagnostic: 'invalid-span',
    },
    {
      spans: [
        [
          [1, Number.MAX_SAFE_INTEGER],
          [1, 1],
        ],
      ],
      diagnostic: 'column-range-out-of-range',
    },
  ];
  it.each(invalid)('rejects $diagnostic without corrupting dimensions', ({ spans, diagnostic }) => {
    const { snapshot, cells, coordinates } = fixture(spans);
    expect(snapshot.valid).toBe(false);
    expect(snapshot.diagnostics.map((entry) => entry.code)).toContain(diagnostic);
    for (const index of cells.keys()) {
      expect(coordinates(index)).toEqual({
        valid: false,
        rowCount: snapshot.rowCount,
        columnCount: snapshot.columnCount,
        rowIndex: 0,
        columnIndex: 0,
        rowSpan: 0,
        columnSpan: 0,
      });
    }
  });
});
