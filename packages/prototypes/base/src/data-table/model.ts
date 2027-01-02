export type DataRecord = Readonly<Record<string, string | number | boolean | null>> &
  Readonly<{ id: string }>;
export type SortDirection = 'none' | 'ascending' | 'descending';
type DataViewOptions = {
  sortKey?: string;
  sortDirection?: SortDirection;
  filter?: string;
  columnFilters?: Readonly<Record<string, string>>;
  page?: number;
  pageSize?: number;
};
type DataViewResult = {
  rows: DataRecord[];
  filteredCount: number;
  pageCount: number;
  page: number;
};
export function dataView(
  rows: readonly DataRecord[],
  options: DataViewOptions = {}
): DataViewResult {
  return buildDataView(rows, options);
}
/** Internal Root projection: retain only the existing source ordinals of visible page records. */
export function dataViewWithPageIndex(rows: readonly DataRecord[], options: DataViewOptions = {}) {
  const pageIndex = new Map<string, number>();
  const view = buildDataView(rows, options, (key, index) => pageIndex.set(key, index));
  return { view, pageIndex };
}
function buildDataView(
  rows: readonly DataRecord[],
  options: DataViewOptions,
  onPageRow?: (key: string, sourceIndex: number) => void
): DataViewResult {
  if (
    rows.some((row) => typeof row.id !== 'string' || !row.id) ||
    new Set(rows.map((row) => row.id)).size !== rows.length
  )
    throw new Error('Data table records require unique non-empty id');
  const query = (options.filter ?? '').trim().toLocaleLowerCase();
  const columnQueries = Object.entries(options.columnFilters ?? {}).map(
    ([key, query]) => [key, query.trim().toLocaleLowerCase()] as const
  );
  let result = rows
    .map((row, index) => ({ row, index }))
    .filter(
      ({ row }) =>
        (!query ||
          Object.values(row).some((value) =>
            String(value ?? '')
              .toLocaleLowerCase()
              .includes(query)
          )) &&
        columnQueries.every(
          ([key, columnQuery]) =>
            !columnQuery ||
            String(row[key] ?? '')
              .toLocaleLowerCase()
              .includes(columnQuery)
        )
    );
  if (options.sortKey && options.sortDirection !== 'none') {
    const key = options.sortKey,
      sign = options.sortDirection === 'descending' ? -1 : 1;
    result.sort((a, b) => {
      const x = a.row[key],
        y = b.row[key];
      const xMissing = x == null || (typeof x === 'number' && Number.isNaN(x));
      const yMissing = y == null || (typeof y === 'number' && Number.isNaN(y));
      const compare = xMissing
        ? yMissing
          ? 0
          : 1
        : yMissing
          ? -1
          : typeof x === 'number' && typeof y === 'number'
            ? x === y
              ? 0
              : x < y
                ? -1
                : 1
            : String(x).localeCompare(String(y));
      return compare * sign || a.index - b.index;
    });
  }
  const filteredCount = result.length,
    size = Math.max(1, Math.trunc(Number.isFinite(options.pageSize) ? options.pageSize! : 10)),
    pageCount = Math.max(1, Math.ceil(filteredCount / size)),
    page = Math.max(
      0,
      Math.min(pageCount - 1, Math.trunc(Number.isFinite(options.page) ? options.page! : 0))
    );
  return {
    rows: result.slice(page * size, (page + 1) * size).map(({ row, index }) => {
      onPageRow?.(row.id, index);
      return row;
    }),
    filteredCount,
    pageCount,
    page,
  };
}
