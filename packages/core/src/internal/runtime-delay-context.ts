export type RuntimeDelayTask = {
  cancel(): void;
};

export type ActiveRuntimeDelayContext = Readonly<{
  prototypeName: string;
  scheduleDelay(durationMs: number, callback: () => void): RuntimeDelayTask;
}>;

const activeRuntimeDelayContexts: ActiveRuntimeDelayContext[] = [];

export function enterActiveRuntimeDelayContext(ctx: ActiveRuntimeDelayContext): void {
  activeRuntimeDelayContexts.push(ctx);
}

export function exitActiveRuntimeDelayContext(): void {
  activeRuntimeDelayContexts.pop();
}

export function getActiveRuntimeDelayContext(): ActiveRuntimeDelayContext | undefined {
  return activeRuntimeDelayContexts.at(-1);
}
