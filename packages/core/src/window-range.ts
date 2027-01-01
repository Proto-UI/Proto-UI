/** Logical range selection only; callers own measurement, generation and materializer leases. */
export function windowRange(
  count: number,
  start: number,
  end: number,
  overscan: number,
  limit: number
) {
  if (
    !Number.isSafeInteger(start) ||
    !Number.isSafeInteger(end) ||
    !Number.isSafeInteger(overscan) ||
    !Number.isSafeInteger(limit) ||
    overscan < 0 ||
    limit < 1 ||
    limit > 10000 ||
    end - start > limit ||
    start < 0 ||
    end < start ||
    end > count
  )
    return;
  let from = Math.max(0, start - overscan);
  let to = Math.min(count, end + overscan);
  if (to - from > limit) {
    from = Math.max(0, start - Math.floor((limit - (end - start)) / 2));
    to = Math.min(count, from + limit);
  }
  return { start: from, end: to };
}
