/** Where a contact was at which time of the input, in ms and in `totalDelta` of one axis. */
export type SpeedTrace = { at: number; total: number }[];

/** How far back the speed at release is taken, in ms. A contact that rests longer has none. */
const VELOCITY_WINDOW = 80;
/** A shorter way than about one frame has no speed that means something. */
const VELOCITY_SPAN = 8;

export function traceMove(trace: SpeedTrace, at: number, total: number): void {
  trace.push({ at, total });
  if (trace.length > 32) trace.shift();
}

/** The mean speed of the last movement, in `totalDelta` per second. 0 after a rest. */
export function speedAt(trace: SpeedTrace, now: number, total: number): number {
  const last = trace[trace.length - 1];
  // The end usually repeats the place of the last move, a little later.
  const at = last?.total === total ? last.at : now;
  const first = trace.find((sample) => at - sample.at <= VELOCITY_WINDOW);
  if (!first || now - at > VELOCITY_WINDOW || at - first.at < VELOCITY_SPAN) return 0;
  return (total - first.total) / ((at - first.at) / 1000);
}
