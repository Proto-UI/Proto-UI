/** Shared interval placement for native coordinates and structural table projection. */
export type GridInterval = { start: number; end: number };

export function firstAvailableColumn(
  occupied: ReadonlyMap<number, readonly GridInterval[]>,
  row: number,
  start: number,
  rowSpan: number,
  columnSpan: number
): number | null {
  let column = start;
  for (;;) {
    const end = column + columnSpan;
    if (!Number.isSafeInteger(end)) return null;
    let next = column;
    for (let offset = 0; offset < rowSpan; offset++) {
      for (const interval of occupied.get(row + offset) ?? []) {
        if (interval.end <= column) continue;
        if (interval.start >= end) break;
        next = Math.max(next, interval.end);
        break;
      }
    }
    if (next === column) return column;
    column = next;
  }
}

export function occupyGrid(
  occupied: Map<number, GridInterval[]>,
  row: number,
  column: number,
  rowSpan: number,
  columnSpan: number
): void {
  const end = column + columnSpan;
  for (let offset = 0; offset < rowSpan; offset++) {
    const rowIndex = row + offset;
    const intervals = occupied.get(rowIndex) ?? [];
    let at = 0;
    while (at < intervals.length && intervals[at]!.end < column) at++;
    let start = column;
    let mergedEnd = end;
    while (at < intervals.length && intervals[at]!.start <= mergedEnd) {
      const current = intervals[at]!;
      start = Math.min(start, current.start);
      mergedEnd = Math.max(mergedEnd, current.end);
      intervals.splice(at, 1);
    }
    intervals.splice(at, 0, { start, end: mergedEnd });
    occupied.set(rowIndex, intervals);
  }
}
